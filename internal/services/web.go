package services

import (
	"errors"
	"fmt"
	"strings"
)

// Probe is a trusted deployment-owned, exact endpoint. Web users select its
// identifier rather than supplying arbitrary server-side network requests.
type Probe struct {
	ID       string `yaml:"id" json:"id"`
	Name     string `yaml:"name" json:"name"`
	URL      string `yaml:"url" json:"-"`
	Status   int    `yaml:"status" json:"-"`
	Contains string `yaml:"contains" json:"-"`
}

func ValidateProbes(probes []Probe) error {
	if len(probes) > 64 {
		return errors.New("too many web service probes")
	}
	seen := map[string]bool{}
	for _, p := range probes {
		if seen[p.ID] || p.URL == "" {
			return errors.New("duplicate or empty web service probe")
		}
		seen[p.ID] = true
		if err := Validate([]Spec{{ID: p.ID, Name: p.Name, HealthURL: p.URL, HealthStatus: p.Status, HealthContains: p.Contains}}); err != nil {
			return err
		}
	}
	return nil
}

// WebRecord is intentionally incapable of specifying executable paths,
// credentials, server-side URLs or local files.
type WebRecord struct {
	Release      ReleaseSpec `json:"release"`
	ID           string      `json:"id,omitempty"`
	Name         string      `json:"name"`
	ConnectionID string      `json:"connectionId"`
	GuestID      int         `json:"guestId"`
	Link         string      `json:"link"`
	ProbeID      string      `json:"probeId"`
}

func (r WebRecord) Spec(probes []Probe, strict bool) (Spec, error) {
	s := Spec{Release: r.Release, ID: r.ID, Name: strings.TrimSpace(r.Name), ConnectionID: r.ConnectionID, GuestID: r.GuestID, Link: r.Link, Managed: true, ProbeID: r.ProbeID}
	if !strings.HasPrefix(r.ID, "web-") || len(r.Link) > 2048 || len(r.ConnectionID) > 128 || len(r.ProbeID) > 64 || r.GuestID > 999999999 {
		return s, errors.New("invalid catalog record")
	}
	if r.ProbeID != "" {
		found := false
		for _, p := range probes {
			if r.ProbeID == p.ID {
				s.HealthURL = p.URL
				s.HealthStatus = p.Status
				s.HealthContains = p.Contains
				found = true
				break
			}
		}
		if !found && strict {
			return s, fmt.Errorf("unknown deployment probe")
		}
	}
	return s, Validate([]Spec{s})
}
