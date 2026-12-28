package api

import (
	"net/http"
	"testing"

	"ferrum/internal/auth"
	"ferrum/internal/services"
)

func TestServiceCatalogPermissions(t *testing.T) {
	e := newTestEnv(t)
	e.server.ConfigureServices([]services.Spec{{ID: "app", Name: "Application", Actions: map[string][]string{"check": {"/bin/true"}}}})
	const url = "/api/v1/services"
	if r := e.get(t, url, nil); r.Code != http.StatusUnauthorized {
		t.Fatal(r.Code)
	}
	admin := e.loginAs(t, "admin", "admin@example.org", "long-test-password", true)
	r := e.get(t, url, admin)
	rows := decode[[]services.Status](t, r)
	if r.Code != 200 || len(rows) != 1 || len(rows[0].Actions) != 1 {
		t.Fatal(r.Code, rows)
	}
	if r = e.do(t, http.MethodPost, url+"/app/actions/exec", map[string]string{}, admin); r.Code != 404 {
		t.Fatal(r.Code, r.Body.String())
	}
	if r = e.do(t, http.MethodPost, url+"/app/actions/check", map[string]string{}, admin); r.Code != 202 {
		t.Fatal(r.Code, r.Body.String())
	}
	if r = e.do(t, http.MethodPost, url+"/app/actions/check", map[string]string{}, admin); r.Code != 409 {
		t.Fatal(r.Code, r.Body.String())
	}
	// Demote the same account and log in again. Unscoped services must disappear.
	viewer := e.loginAs(t, "admin", "admin@example.org", "long-test-password", false)
	r = e.get(t, url, viewer)
	rows = decode[[]services.Status](t, r)
	if r.Code != 200 || len(rows) != 0 {
		t.Fatal(r.Code, rows)
	}
	if r = e.do(t, http.MethodPost, url+"/app/actions/check", map[string]string{}, viewer); r.Code != 403 {
		t.Fatal(r.Code, r.Body.String())
	}
}

func TestServiceCatalogScopedAndSessionOnly(t *testing.T) {
	a := newAccessEnv(t)
	a.grant(t, "none", map[string]string{"mine": "viewer"})
	a.server.ConfigureServices([]services.Spec{
		{ID: "visible", Name: "Visible", ConnectionID: "mine", GuestID: 101, Actions: map[string][]string{"check": {"/bin/true"}}},
		{ID: "hidden", Name: "Hidden", ConnectionID: "theirs"},
		{ID: "orphaned", Name: "Orphaned", ConnectionID: "missing"},
	})
	const url = "/api/v1/services"
	rows := decode[[]services.Status](t, a.get(t, url, a.sam))
	if len(rows) != 1 || rows[0].ID != "visible" || len(rows[0].Actions) != 0 {
		t.Fatal(rows)
	}
	enableAPI(t, a.testEnv, a.admin, true, false)
	key, _, err := a.auth().CreateAPIKey(t.Context(), a.userID(t, "admin"), "test", auth.ScopeAPI, 0)
	if err != nil {
		t.Fatal(err)
	}
	wantCode(t, "API key cannot invoke service action", a.withKey(t, key, http.MethodPost, url+"/visible/actions/check", "{}"), http.StatusForbidden)
	wantCode(t, "cross-origin session cannot invoke service action", a.doWithHeaders(t, http.MethodPost, url+"/visible/actions/check", map[string]string{}, a.admin, map[string]string{"Origin": "https://evil.example", "Sec-Fetch-Site": "cross-site"}), http.StatusForbidden)
}

func TestServiceManagement(t *testing.T) {
	e := newAccessEnv(t)
	if err := e.server.ConfigureServices([]services.Spec{{ID: "static", Name: "Static"}}, []services.Probe{{ID: "trusted", Name: "Trusted", URL: "https://example.org/health"}}); err != nil {
		t.Fatal(err)
	}
	const path = "/api/v1/services"
	body := map[string]any{"name": "Example", "connectionId": "mine", "guestId": 101, "link": "https://example.org", "probeId": "trusted"}
	wantCode(t, "viewer denied", e.do(t, http.MethodPost, path, body, e.sam), 403)
	withCommand := map[string]any{"name": "Bad", "actions": map[string]any{"update": []string{"/bin/sh"}}}
	wantCode(t, "unknown command field", e.do(t, http.MethodPost, path, withCommand, e.admin), 400)
	wantCode(t, "unknown URL field", e.do(t, http.MethodPost, path, map[string]any{"name": "Bad", "healthUrl": "http://127.0.0.1"}, e.admin), 400)
	wantCode(t, "untrusted probe", e.do(t, http.MethodPost, path, map[string]any{"name": "Bad", "probeId": "http://127.0.0.1"}, e.admin), 400)
	wantCode(t, "unsafe link", e.do(t, http.MethodPost, path, map[string]any{"name": "Bad", "link": "javascript:alert(1)"}, e.admin), 400)
	rr := e.do(t, http.MethodPost, path, body, e.admin)
	wantCode(t, "create", rr, 201)
	rec := decode[services.WebRecord](t, rr)
	if rec.ID == "" {
		t.Fatal("missing ID")
	}
	e.grant(t, "none", map[string]string{"mine": "viewer"})
	rows := decode[[]services.Status](t, e.get(t, path, e.sam))
	if len(rows) != 1 || !rows[0].Managed || rows[0].ID != rec.ID || len(rows[0].Actions) != 0 {
		t.Fatal(rows)
	}
	if err := e.server.ConfigureServices([]services.Spec{{ID: "static", Name: "Static"}}); err != nil {
		t.Fatal(err)
	}
	rows = decode[[]services.Status](t, e.get(t, path, e.admin))
	if len(rows) != 2 {
		t.Fatal("not persisted", rows)
	}
	body["probeId"] = ""
	body["name"] = "Renamed"
	wantCode(t, "edit", e.do(t, http.MethodPut, path+"/"+rec.ID, body, e.admin), 200)
	wantCode(t, "static protected", e.do(t, http.MethodDelete, path+"/static", nil, e.admin), 404)
	wantCode(t, "delete", e.do(t, http.MethodDelete, path+"/"+rec.ID, nil, e.admin), 204)
	wantCode(t, "delete missing", e.do(t, http.MethodDelete, path+"/"+rec.ID, nil, e.admin), 404)
}
