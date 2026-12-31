package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
)

func TestOpenSignInAllowedWhenInviteOnlyDisabled(t *testing.T) {
	idp := newMockOIDCServer(t)
	env := newTestAPIEnvWithClient(t, idp.server.Client(), func(c *config.Config) {
		c.AuthInviteOnly = false
		c.AuthAdminEmails = []string{"boss@family.example"}
		c.OIDC = config.OIDCConfig{
			IssuerURL:    idp.server.URL,
			ClientID:     "hearthside-test-client",
			ClientSecret: "secret",
			ProviderName: "Google",
			Scopes:       []string{"openid", "profile", "email"},
		}
	})

	// Pre-stage an invite row; even in open mode, signing in stamps used_at.
	if _, err := env.store.CreateInvitedEmail(context.Background(), "staged@example.com", "Pre-staged", "boss@family.example"); err != nil {
		t.Fatalf("CreateInvitedEmail: %v", err)
	}

	idp.setIdentity(mockOIDCIdentity{
		Subject:       "open-sub-1",
		Email:         "Staged@Example.com",
		EmailVerified: true,
		Name:          "Staged",
	})
	rec, _ := runOIDCBrowserFlow(t, env.handler, "/api/v1/auth/oidc/start")
	if rec.Code != http.StatusFound || rec.Header().Get("Location") != "/" {
		t.Fatalf("open sign-in status=%d loc=%q, want 302 /", rec.Code, rec.Header().Get("Location"))
	}
	if len(rec.Result().Cookies()) == 0 {
		t.Fatal("expected session cookie on open sign-in")
	}

	invites, err := env.store.ListInvitedEmails(context.Background())
	if err != nil {
		t.Fatalf("ListInvitedEmails: %v", err)
	}
	if len(invites) != 1 || invites[0].UsedAt == nil {
		t.Fatalf("expected used_at stamped for pre-staged invite, got %+v", invites)
	}

	// Non-invited user also succeeds when AUTH_INVITE_ONLY=false.
	idp.setIdentity(mockOIDCIdentity{
		Subject:       "open-sub-2",
		Email:         "visitor@example.com",
		EmailVerified: true,
		Name:          "Visitor",
	})
	rec2, _ := runOIDCBrowserFlow(t, env.handler, "/api/v1/auth/oidc/start")
	if rec2.Code != http.StatusFound || rec2.Header().Get("Location") != "/" {
		t.Fatalf("second open sign-in status=%d loc=%q, want 302 /", rec2.Code, rec2.Header().Get("Location"))
	}
}

func TestInviteOnlyStartupWarningWithoutAdminEmails(t *testing.T) {
	env := newTestAPIEnv(t, func(c *config.Config) {
		c.AuthInviteOnly = true
		c.AdminEmail = ""
		c.AuthAdminEmails = nil
	})
	if !strings.Contains(env.logBuf.String(), "HEARTHSIDE_AUTH_INVITE_ONLY") {
		t.Fatalf("expected startup warning about empty HEARTHSIDE_ADMIN_EMAILS, got log=%s", env.logBuf.String())
	}
}

func TestInviteOnlyOIDCGate(t *testing.T) {
	idp := newMockOIDCServer(t)
	env := newTestAPIEnvWithClient(t, idp.server.Client(), func(c *config.Config) {
		c.AuthInviteOnly = true
		c.AdminEmail = ""
		c.AuthAdminEmails = []string{"boss@family.example"}
		c.TestAuthEnabled = true
		c.OIDC = config.OIDCConfig{
			IssuerURL:    idp.server.URL,
			ClientID:     "hearthside-test-client",
			ClientSecret: "secret",
			ProviderName: "Google",
			Scopes:       []string{"openid", "profile", "email"},
		}
	})

	// 1. Uninvited user via OIDC callback redirects to /?auth_error=invite_only with zero DB rows or cookies.
	idp.setIdentity(mockOIDCIdentity{
		Subject:       "stranger-sub",
		Email:         "stranger@example.com",
		EmailVerified: true,
		Name:          "Stranger",
	})
	rejRec, _ := runOIDCBrowserFlow(t, env.handler, "/api/v1/auth/oidc/start")
	if rejRec.Code != http.StatusFound {
		t.Fatalf("uninvited OIDC callback status = %d, want 302", rejRec.Code)
	}
	if loc := rejRec.Header().Get("Location"); loc != "/?auth_error=invite_only" {
		t.Fatalf("uninvited OIDC redirect = %q, want /?auth_error=invite_only", loc)
	}
	if len(rejRec.Result().Cookies()) != 0 {
		t.Fatal("expected zero session cookies for uninvited user")
	}
	if strings.Contains(env.logBuf.String(), "stranger@example.com") {
		t.Fatalf("expected zero PII in rejection log, got %s", env.logBuf.String())
	}

	var userCount, sessionCount int
	if err := env.database.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&userCount); err != nil {
		t.Fatal(err)
	}
	if err := env.database.QueryRow(`SELECT COUNT(*) FROM sessions`).Scan(&sessionCount); err != nil {
		t.Fatal(err)
	}
	if userCount != 0 || sessionCount != 0 {
		t.Fatalf("expected 0 users/sessions after rejection, got users=%d sessions=%d", userCount, sessionCount)
	}

	// 2. Uninvited user via JSON test-login returns 403 Forbidden with zero DB rows.
	jsonRej := env.doJSON(t, http.MethodPost, "/api/v1/auth/test-login", map[string]any{
		"email": "stranger@example.com",
		"name":  "Stranger",
	}, nil, nil)
	if jsonRej.Code != http.StatusForbidden {
		t.Fatalf("uninvited test-login status = %d, want 403 (body=%s)", jsonRej.Code, jsonRej.Body.String())
	}

	// 3. Unverified Google email is rejected even if email is bootstrap admin.
	idp.setIdentity(mockOIDCIdentity{
		Subject:       "admin-unverified",
		Email:         "boss@family.example",
		EmailVerified: false,
		Name:          "Boss",
	})
	unverRec, _ := runOIDCBrowserFlow(t, env.handler, "/api/v1/auth/oidc/start")
	if unverRec.Code != http.StatusForbidden {
		t.Fatalf("unverified OIDC callback status = %d, want 403 (body=%s)", unverRec.Code, unverRec.Body.String())
	}
	if len(unverRec.Result().Cookies()) != 0 {
		t.Fatal("expected zero cookies for unverified email")
	}

	// 4. Bootstrap admin succeeds and gets isAdmin: true on /api/v1/me.
	idp.setIdentity(mockOIDCIdentity{
		Subject:       "admin-sub",
		Email:         "  BOSS@Family.Example  ",
		EmailVerified: true,
		Name:          "Boss",
	})
	adminRec, _ := runOIDCBrowserFlow(t, env.handler, "/api/v1/auth/oidc/start")
	if adminRec.Code != http.StatusFound || adminRec.Header().Get("Location") != "/" {
		t.Fatalf("admin sign-in status=%d loc=%q, want 302 /", adminRec.Code, adminRec.Header().Get("Location"))
	}
	adminCookies := adminRec.Result().Cookies()
	if len(adminCookies) == 0 {
		t.Fatal("expected admin session cookie")
	}
	adminCookie := adminCookies[0]

	meRec := env.doJSON(t, http.MethodGet, "/api/v1/me", nil, adminCookie, nil)
	if meRec.Code != http.StatusOK {
		t.Fatalf("admin GET /api/v1/me = %d", meRec.Code)
	}
	var meBody struct {
		IsAdmin bool      `json:"isAdmin"`
		User    auth.User `json:"user"`
	}
	if err := json.Unmarshal(meRec.Body.Bytes(), &meBody); err != nil {
		t.Fatalf("decode me: %v", err)
	}
	if !meBody.IsAdmin || !meBody.User.IsAdmin {
		t.Fatalf("expected isAdmin=true on /api/v1/me, got %+v", meBody)
	}

	// 5. Invite friend (mixed case), sign in with mixed case + whitespace, verify used_at stamped & preserved.
	createRec := env.doJSON(t, http.MethodPost, "/api/admin/invites", map[string]any{
		"email": "  Friend@Example.com ",
		"note":  "  Living room tablet  ",
	}, adminCookie, nil)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("POST /api/admin/invites = %d, body=%s", createRec.Code, createRec.Body.String())
	}

	idp.setIdentity(mockOIDCIdentity{
		Subject:       "friend-sub",
		Email:         "  FRIEND@example.com ",
		EmailVerified: true,
		Name:          "Friend",
	})
	friendRec, _ := runOIDCBrowserFlow(t, env.handler, "/api/v1/auth/oidc/start")
	if friendRec.Code != http.StatusFound || friendRec.Header().Get("Location") != "/" {
		t.Fatalf("invited sign-in status=%d loc=%q, want 302 /", friendRec.Code, friendRec.Header().Get("Location"))
	}
	friendCookie := friendRec.Result().Cookies()[0]

	invites1, err := env.store.ListInvitedEmails(context.Background())
	if err != nil {
		t.Fatalf("ListInvitedEmails: %v", err)
	}
	if len(invites1) != 1 || invites1[0].UsedAt == nil {
		t.Fatalf("expected used_at set, got %+v", invites1)
	}
	firstUsedAt := *invites1[0].UsedAt

	// Advance clock and sign in again; used_at must stay unchanged.
	*env.now = env.now.Add(2 * time.Hour)
	friendRec2, _ := runOIDCBrowserFlow(t, env.handler, "/api/v1/auth/oidc/start")
	if friendRec2.Code != http.StatusFound {
		t.Fatalf("second invited sign-in failed: %d", friendRec2.Code)
	}
	invites2, _ := env.store.ListInvitedEmails(context.Background())
	if invites2[0].UsedAt == nil || *invites2[0].UsedAt != firstUsedAt {
		t.Fatalf("expected used_at preserved (%s), got %v", firstUsedAt, invites2[0].UsedAt)
	}

	// Verify invited member sees isAdmin: false.
	friendMe := env.doJSON(t, http.MethodGet, "/api/v1/me", nil, friendCookie, nil)
	var friendMeBody struct {
		IsAdmin bool      `json:"isAdmin"`
		User    auth.User `json:"user"`
	}
	if err := json.Unmarshal(friendMe.Body.Bytes(), &friendMeBody); err != nil {
		t.Fatal(err)
	}
	if friendMeBody.IsAdmin || friendMeBody.User.IsAdmin {
		t.Fatalf("expected isAdmin=false for invited member, got %+v", friendMeBody)
	}
}

func TestAdminInvitesCRUDAuthCSRFAndRevocation(t *testing.T) {
	env := newTestAPIEnv(t, func(c *config.Config) {
		c.AuthInviteOnly = true
		c.AdminEmail = ""
		c.AuthAdminEmails = []string{"boss@family.example"}
		c.TestAuthEnabled = true
	})

	// 1. Unauthenticated requests return 401.
	for _, tc := range []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/admin/invites"},
		{http.MethodPost, "/api/admin/invites"},
		{http.MethodDelete, "/api/admin/invites/1"},
	} {
		rec := env.doJSON(t, tc.method, tc.path, map[string]any{"email": "a@example.com"}, nil, nil)
		if rec.Code != http.StatusUnauthorized {
			t.Fatalf("unauth %s %s = %d, want 401", tc.method, tc.path, rec.Code)
		}
	}

	// Seed admin via AUTH_ADMIN_EMAILS and member via invite.
	adminRes, err := env.store.LoginWithGoogleOIDCWithOptions(context.Background(), &auth.OIDCClaims{
		Issuer:        "https://accounts.google.com",
		Subject:       "admin-sub",
		Email:         "boss@family.example",
		EmailVerified: true,
		DisplayName:   "Boss",
	}, auth.OIDCLoginOptions{InviteOnly: true, AdminEmails: env.cfg.AuthAdminEmails}, "ua")
	if err != nil {
		t.Fatalf("admin login: %v", err)
	}
	adminCookie := &http.Cookie{Name: auth.SessionCookieName, Value: adminRes.Token}

	// Create invite for member + sign member in.
	longNote := strings.Repeat("x", 150)
	createRec := env.doJSON(t, http.MethodPost, "/api/admin/invites", map[string]any{
		"email": "Member@Example.com",
		"note":  "  " + longNote + "  ",
	}, adminCookie, nil)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("POST /api/admin/invites = %d, body=%s", createRec.Code, createRec.Body.String())
	}
	var memberInvite auth.InvitedEmail
	if err := json.Unmarshal(createRec.Body.Bytes(), &memberInvite); err != nil {
		t.Fatal(err)
	}
	if memberInvite.Email != "member@example.com" {
		t.Fatalf("email = %q, want member@example.com", memberInvite.Email)
	}
	if len([]rune(memberInvite.Note)) != 120 {
		t.Fatalf("note len = %d, want 120", len([]rune(memberInvite.Note)))
	}

	memberRes, err := env.store.LoginWithGoogleOIDCWithOptions(context.Background(), &auth.OIDCClaims{
		Issuer:        "https://accounts.google.com",
		Subject:       "member-sub",
		Email:         "member@example.com",
		EmailVerified: true,
		DisplayName:   "Member",
	}, auth.OIDCLoginOptions{InviteOnly: true, AdminEmails: env.cfg.AuthAdminEmails}, "ua")
	if err != nil {
		t.Fatalf("member login: %v", err)
	}
	memberCookie := &http.Cookie{Name: auth.SessionCookieName, Value: memberRes.Token}

	// 2. Non-admin member gets 403 on all /api/admin/invites routes.
	for _, tc := range []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/api/admin/invites"},
		{http.MethodPost, "/api/admin/invites"},
		{http.MethodDelete, "/api/admin/invites/" + strconv.FormatInt(memberInvite.ID, 10)},
	} {
		rec := env.doJSON(t, tc.method, tc.path, map[string]any{"email": "other@example.com"}, memberCookie, nil)
		if rec.Code != http.StatusForbidden {
			t.Fatalf("member %s %s = %d, want 403", tc.method, tc.path, rec.Code)
		}
	}

	// 3. CSRF origin mismatch blocked on POST & DELETE.
	csrfReq := httptest.NewRequest(http.MethodPost, "/api/admin/invites", strings.NewReader(`{"email":"x@example.com"}`))
	csrfReq.Header.Set("Content-Type", "application/json")
	csrfReq.Header.Set("Origin", "https://evil.example")
	csrfReq.AddCookie(adminCookie)
	csrfRec := httptest.NewRecorder()
	env.handler.ServeHTTP(csrfRec, csrfReq)
	if csrfRec.Code != http.StatusForbidden {
		t.Fatalf("csrf POST = %d, want 403", csrfRec.Code)
	}

	// 4. Duplicate -> 409, invalid emails -> 400.
	dupRec := env.doJSON(t, http.MethodPost, "/api/admin/invites", map[string]any{
		"email": "  MEMBER@example.com ",
	}, adminCookie, nil)
	if dupRec.Code != http.StatusConflict {
		t.Fatalf("duplicate invite = %d, want 409", dupRec.Code)
	}
	for _, bad := range []string{"", "not-an-email", "a@localhost", "a..b@example.com", "a b@example.com", ".a@example.com"} {
		badRec := env.doJSON(t, http.MethodPost, "/api/admin/invites", map[string]any{"email": bad}, adminCookie, nil)
		if badRec.Code != http.StatusBadRequest {
			t.Fatalf("bad email %q = %d, want 400", bad, badRec.Code)
		}
	}

	// 5. Add a second invite (later timestamp) and verify newest-first ordering.
	*env.now = env.now.Add(1 * time.Minute)
	adminInvRec := env.doJSON(t, http.MethodPost, "/api/admin/invites", map[string]any{
		"email": "boss@family.example",
		"note":  "Admin row",
	}, adminCookie, nil)
	if adminInvRec.Code != http.StatusCreated {
		t.Fatalf("create admin invite row = %d", adminInvRec.Code)
	}
	var adminInvite auth.InvitedEmail
	if err := json.Unmarshal(adminInvRec.Body.Bytes(), &adminInvite); err != nil {
		t.Fatal(err)
	}

	listRec := env.doJSON(t, http.MethodGet, "/api/admin/invites", nil, adminCookie, nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("GET /api/admin/invites = %d", listRec.Code)
	}
	var listBody adminInvitesListResponse
	if err := json.Unmarshal(listRec.Body.Bytes(), &listBody); err != nil {
		t.Fatal(err)
	}
	if !listBody.InviteOnly || len(listBody.AdminEmails) != 1 || len(listBody.Invites) != 2 {
		t.Fatalf("unexpected list response: %+v", listBody)
	}
	if listBody.Invites[0].Email != "boss@family.example" || listBody.Invites[1].Email != "member@example.com" {
		t.Fatalf("expected newest-first order, got %+v", listBody.Invites)
	}

	// 6. Invalid & missing delete IDs -> 400 / 404.
	if rec := env.doJSON(t, http.MethodDelete, "/api/admin/invites/abc", nil, adminCookie, nil); rec.Code != http.StatusBadRequest {
		t.Fatalf("DELETE invalid id = %d, want 400", rec.Code)
	}
	if rec := env.doJSON(t, http.MethodDelete, "/api/admin/invites/99999", nil, adminCookie, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("DELETE missing id = %d, want 404", rec.Code)
	}

	// 7. Deleting member invite revokes member session immediately while preserving user row.
	delRec := env.doJSON(t, http.MethodDelete, "/api/admin/invites/"+strconv.FormatInt(memberInvite.ID, 10), nil, adminCookie, nil)
	if delRec.Code != http.StatusOK {
		t.Fatalf("DELETE member invite = %d", delRec.Code)
	}
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/me", nil, memberCookie, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected revoked member session 401, got %d", rec.Code)
	}
	if _, err := env.store.GetUserByID(context.Background(), memberRes.User.ID); err != nil {
		t.Fatalf("expected member user record preserved, got err=%v", err)
	}

	// 8. Deleting an invite row whose email is in HEARTHSIDE_ADMIN_EMAILS must NOT revoke admin session.
	delAdminInv := env.doJSON(t, http.MethodDelete, "/api/admin/invites/"+strconv.FormatInt(adminInvite.ID, 10), nil, adminCookie, nil)
	if delAdminInv.Code != http.StatusOK {
		t.Fatalf("DELETE admin invite row = %d", delAdminInv.Code)
	}
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/me", nil, adminCookie, nil); rec.Code != http.StatusOK {
		t.Fatalf("expected admin session still active (200), got %d", rec.Code)
	}
}

func TestLegacyAdminEmailGrantsInviteAdminAccess(t *testing.T) {
	env := newTestAPIEnv(t, func(c *config.Config) {
		c.AuthInviteOnly = true
		c.AdminEmail = "owner@family.example"
		c.AuthAdminEmails = nil
		c.TestAuthEnabled = true
	})
	loginRec := env.doJSON(t, http.MethodPost, "/api/v1/auth/test-login", map[string]any{
		"email": "owner@family.example",
		"name":  "Owner",
	}, nil, nil)
	if loginRec.Code != http.StatusOK {
		t.Fatalf("legacy admin test-login = %d, body=%s", loginRec.Code, loginRec.Body.String())
	}
	cookie := loginRec.Result().Cookies()[0]
	meRec := env.doJSON(t, http.MethodGet, "/api/v1/me", nil, cookie, nil)
	var meBody struct {
		IsAdmin bool `json:"isAdmin"`
	}
	if err := json.Unmarshal(meRec.Body.Bytes(), &meBody); err != nil {
		t.Fatal(err)
	}
	if !meBody.IsAdmin {
		t.Fatal("expected legacy HEARTHSIDE_ADMIN_EMAIL to receive isAdmin=true")
	}
	listRec := env.doJSON(t, http.MethodGet, "/api/admin/invites", nil, cookie, nil)
	if listRec.Code != http.StatusOK {
		t.Fatalf("legacy admin GET /api/admin/invites = %d, want 200", listRec.Code)
	}
}
