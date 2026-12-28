package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"golang.org/x/sync/singleflight"
)

// ReleaseSpec addresses only supported public services, never an arbitrary URL.
type ReleaseSpec struct {
	Provider         string `yaml:"provider" json:"provider"`
	Repository       string `yaml:"repository" json:"repository"`
	Tag              string `yaml:"tag" json:"tag"`
	InstalledVersion string `yaml:"installedVersion" json:"installedVersion"`
}

var githubRepo = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$`)
var ociRepo = regexp.MustCompile(`^[a-z0-9]+(?:[._-][a-z0-9]+)*(?:/[a-z0-9]+(?:[._-][a-z0-9]+)*){1,7}$`)
var ociTag = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$`)
var digestPattern = regexp.MustCompile(`^sha256:[0-9a-f]{64}$`)
var stableSemver = regexp.MustCompile(`^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`)

func (r ReleaseSpec) enabled() bool { return r.Provider != "" }
func (r ReleaseSpec) valid() bool {
	if !r.enabled() {
		return r.Repository == "" && r.Tag == "" && r.InstalledVersion == ""
	}
	if len(r.Repository) > 200 || len(r.InstalledVersion) > 128 || strings.ContainsAny(r.InstalledVersion, "\r\n\t") {
		return false
	}
	switch r.Provider {
	case "github":
		return githubRepo.MatchString(r.Repository) && r.Tag == ""
	case "dockerhub", "ghcr":
		return ociRepo.MatchString(r.Repository) && ociTag.MatchString(r.Tag) && (r.InstalledVersion == "" || digestPattern.MatchString(r.InstalledVersion))
	default:
		return false
	}
}

func releaseState(r ReleaseSpec, installed, latest string) string {
	if installed == "" || latest == "" {
		return "unknown"
	}
	if r.Provider != "github" {
		if !digestPattern.MatchString(installed) || !digestPattern.MatchString(latest) {
			return "unknown"
		}
		if installed == latest {
			return "ok"
		}
		// A mutable channel can move backwards; "different" means changed digest,
		// not a proven newer version. Do not equate an index digest with a platform digest.
		return "different"
	}
	if installed == latest {
		return "ok"
	}
	a, b := stableSemver.FindStringSubmatch(installed), stableSemver.FindStringSubmatch(latest)
	if a == nil || b == nil {
		return "different"
	}
	for i := 1; i <= 3; i++ {
		old, e1 := strconv.ParseUint(a[i], 10, 64)
		next, e2 := strconv.ParseUint(b[i], 10, 64)
		if e1 != nil || e2 != nil {
			return "different"
		}
		if next > old {
			return "update"
		}
		if next < old {
			return "different"
		}
	}
	return "ok"
}

type releaseCacheRow struct {
	value   string
	ok      bool
	expires time.Time
}
type releaseCache struct {
	rows  map[string]releaseCacheRow
	group singleflight.Group
}

func (m *Manager) nativeLatest(ctx context.Context, r ReleaseSpec) (string, bool) {
	// Shared anonymous registry/API quota: deduplicate by provider/repo/tag,
	// not by manually supplied installed version.
	key := r.Provider + ":" + strings.ToLower(r.Repository) + ":" + r.Tag
	m.mu.RLock()
	cached, exists := m.releases.rows[key]
	m.mu.RUnlock()
	if exists && time.Now().Before(cached.expires) {
		return cached.value, cached.ok
	}
	value, _, _ := m.releases.group.Do(key, func() (any, error) {
		m.mu.RLock()
		cached, exists := m.releases.rows[key]
		m.mu.RUnlock()
		if exists && time.Now().Before(cached.expires) {
			return cached, nil
		}
		val, err := m.fetchRelease(ctx, r)
		ttl := 2 * time.Hour
		if err != nil {
			ttl = 15 * time.Minute
		}
		row := releaseCacheRow{val, err == nil, time.Now().Add(ttl)}
		m.mu.Lock()
		// Web edits can create unlimited keys over time. Bound resident cache.
		if len(m.releases.rows) >= 256 {
			clear(m.releases.rows)
		}
		m.releases.rows[key] = row
		m.mu.Unlock()
		return row, nil
	})
	row := value.(releaseCacheRow)
	return row.value, row.ok
}

func (m *Manager) fetchRelease(ctx context.Context, r ReleaseSpec) (string, error) {
	if !r.enabled() || !r.valid() {
		return "", errors.New("invalid release source")
	}
	if r.Provider == "github" {
		body, status, err := m.fetch(ctx, "https://api.github.com/repos/"+r.Repository+"/releases/latest")
		if err != nil || status != 200 {
			return "", errors.New("release source unavailable")
		}
		var result struct {
			Tag        string `json:"tag_name"`
			Draft      bool   `json:"draft"`
			Prerelease bool   `json:"prerelease"`
		}
		if json.Unmarshal(body, &result) != nil || result.Draft || result.Prerelease || result.Tag == "" || len(result.Tag) > 128 || strings.ContainsAny(result.Tag, "\r\n\t") {
			return "", errors.New("invalid release response")
		}
		return result.Tag, nil
	}
	host, authHost, service := "registry-1.docker.io", "https://auth.docker.io/token", "registry.docker.io"
	if r.Provider == "ghcr" {
		host, authHost, service = "ghcr.io", "https://ghcr.io/token", "ghcr.io"
	}
	endpoint := "https://" + host + "/v2/" + r.Repository + "/manifests/" + r.Tag
	digest, status, err := m.manifestDigest(ctx, endpoint, "")
	if err == nil && status == 200 {
		return digest, nil
	}
	if status != 401 {
		return "", errors.New("registry unavailable")
	}
	// Do not follow WWW-Authenticate realms or redirects supplied by the remote
	// server. Only the known anonymous token service for this registry is used.
	query := url.Values{"service": {service}, "scope": {"repository:" + r.Repository + ":pull"}}
	body, status, err := m.fetch(ctx, authHost+"?"+query.Encode())
	if err != nil || status != 200 {
		return "", errors.New("registry token unavailable")
	}
	var token struct {
		Token       string `json:"token"`
		AccessToken string `json:"access_token"`
	}
	if json.Unmarshal(body, &token) != nil {
		return "", errors.New("invalid registry token")
	}
	if token.Token == "" {
		token.Token = token.AccessToken
	}
	if len(token.Token) == 0 || len(token.Token) > 16384 || strings.ContainsAny(token.Token, "\r\n\t ") {
		return "", errors.New("invalid registry token")
	}
	digest, status, err = m.manifestDigest(ctx, endpoint, token.Token)
	if err != nil || status != 200 {
		return "", errors.New("manifest unavailable")
	}
	return digest, nil
}
func (m *Manager) manifestDigest(ctx context.Context, endpoint, token string) (string, int, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, endpoint, nil)
	if err != nil {
		return "", 0, err
	}
	req.Header.Set("Accept", "application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := m.client.Do(req)
	if err != nil {
		return "", 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return "", resp.StatusCode, fmt.Errorf("registry returned status %d", resp.StatusCode)
	}
	digest := resp.Header.Get("Docker-Content-Digest")
	if !digestPattern.MatchString(digest) {
		return "", resp.StatusCode, errors.New("invalid manifest digest")
	}
	return digest, resp.StatusCode, nil
}
