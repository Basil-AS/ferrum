package services

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"testing"
)

type releaseTransport func(*http.Request) (*http.Response, error)

func (f releaseTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func response(code int, body string, headers http.Header) *http.Response {
	return &http.Response{StatusCode: code, Body: io.NopCloser(strings.NewReader(body)), Header: headers}
}
func TestNativeReleaseValidation(t *testing.T) {
	for _, r := range []ReleaseSpec{
		{Provider: "github", Repository: "owner/repo/../secret"},
		{Provider: "github", Repository: "https://169.254.169.254/owner/repo"},
		{Provider: "dockerhub", Repository: "owner/../app", Tag: "latest"},
		{Provider: "ghcr", Repository: "owner/app", Tag: "latest?x"},
		{Provider: "dockerhub", Repository: "owner/app", Tag: "latest", InstalledVersion: "latest"},
		{Provider: "custom", Repository: "example.org/app", Tag: "latest"},
	} {
		if r.valid() {
			t.Errorf("accepted %+v", r)
		}
	}
	for _, r := range []ReleaseSpec{{Provider: "github", Repository: "org/repo"}, {Provider: "ghcr", Repository: "org/app", Tag: "latest"}, {Provider: "dockerhub", Repository: "library/nginx", Tag: "stable"}} {
		if !r.valid() {
			t.Errorf("rejected %+v", r)
		}
	}
}
func TestReleaseState(t *testing.T) {
	g := ReleaseSpec{Provider: "github"}
	for _, v := range []struct{ a, b, want string }{{"1.2.3", "v1.3.0", "update"}, {"2.0.0", "1.0.0", "different"}, {"1.0.0-beta", "1.0.0", "different"}, {"v1.0.0", "1.0.0", "ok"}, {"", "1.0.0", "unknown"}} {
		if got := releaseState(g, v.a, v.b); got != v.want {
			t.Errorf("%s %s -> %s", v.a, v.b, got)
		}
	}
}
func TestNativeRegistryFixedAuthentication(t *testing.T) {
	digest := "sha256:" + strings.Repeat("a", 64)
	for _, provider := range []string{"ghcr", "dockerhub"} {
		t.Run(provider, func(t *testing.T) {
			m := New(nil, nil)
			calls := 0
			host, auth := "ghcr.io", "ghcr.io"
			if provider == "dockerhub" {
				host, auth = "registry-1.docker.io", "auth.docker.io"
			}
			m.client.Transport = releaseTransport(func(r *http.Request) (*http.Response, error) {
				calls++
				if r.URL.Scheme != "https" {
					t.Fatal(r.URL)
				}
				switch calls {
				case 1:
					if r.Method != "HEAD" || r.URL.Host != host || r.URL.Path != "/v2/org/app/manifests/latest" || r.Header.Get("Authorization") != "" {
						t.Fatal(r)
					}
					return response(401, "", http.Header{"Www-Authenticate": {"Bearer realm=\"https://evil.example/token\""}}), nil
				case 2:
					if r.URL.Host != auth || r.URL.Path != "/token" || r.URL.Query().Get("scope") != "repository:org/app:pull" || r.Header.Get("Authorization") != "" {
						t.Fatal(r)
					}
					return response(200, `{"token":"fixture-token"}`, http.Header{}), nil
				case 3:
					if r.URL.Host != host || r.Header.Get("Authorization") != "Bearer fixture-token" {
						t.Fatal(r)
					}
					return response(200, "", http.Header{"Docker-Content-Digest": {digest}}), nil
				default:
					return nil, fmt.Errorf("unexpected request: %s", r.URL)
				}
			})
			release := ReleaseSpec{Provider: provider, Repository: "org/app", Tag: "latest"}
			if v, ok := m.nativeLatest(context.Background(), release); !ok || v != digest {
				t.Fatal(v, ok)
			}
			if v, ok := m.nativeLatest(context.Background(), release); !ok || v != digest || calls != 3 {
				t.Fatal("cache", v, ok, calls)
			}
		})
	}
}
func TestNativeGithubNoRedirect(t *testing.T) {
	m := New(nil, nil)
	calls := 0
	m.client.Transport = releaseTransport(func(r *http.Request) (*http.Response, error) {
		calls++
		if r.URL.Host != "api.github.com" || r.URL.Path != "/repos/org/app/releases/latest" {
			t.Fatal(r.URL)
		}
		return response(302, "", http.Header{"Location": {"https://evil.example/"}}), nil
	})
	if _, err := m.fetchRelease(t.Context(), ReleaseSpec{Provider: "github", Repository: "org/app"}); err == nil || calls != 1 {
		t.Fatal("redirect followed")
	}
}
