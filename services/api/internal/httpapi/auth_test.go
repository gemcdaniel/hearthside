package httpapi

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

const (
	testPublicBaseURL = "http://localhost:5173"
	testAdminEmail    = "admin@family.example"
)

type testAPIEnv struct {
	database *sql.DB
	store    *auth.Store
	handler  http.Handler
	logBuf   *bytes.Buffer
	now      *time.Time
	cfg      config.Config
}

func newTestAPIEnv(t *testing.T, modifyCfg func(*config.Config)) *testAPIEnv {
	t.Helper()
	return newTestAPIEnvWithClient(t, nil, modifyCfg)
}

func newTestAPIEnvWithClient(t *testing.T, httpClient *http.Client, modifyCfg func(*config.Config)) *testAPIEnv {
	t.Helper()
	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "api.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	t.Cleanup(func() {
		_ = database.Close()
	})
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	now := time.Date(2026, 12, 20, 15, 0, 0, 0, time.UTC)
	nowFn := func() time.Time { return now }
	var logBuf bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logBuf, nil))
	cfg := config.Config{
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		AdminEmail:    testAdminEmail,
		CookieSecure:  false,
		LogLevel:      slog.LevelInfo,
	}
	if modifyCfg != nil {
		modifyCfg(&cfg)
	}

	handler := NewHandler(Dependencies{
		DB:             database,
		Logger:         logger,
		Config:         cfg,
		OIDCHTTPClient: httpClient,
		Now:            nowFn,
	})

	return &testAPIEnv{
		database: database,
		store:    auth.NewStore(database, nowFn),
		handler:  handler,
		logBuf:   &logBuf,
		now:      &now,
		cfg:      cfg,
	}
}

func (e *testAPIEnv) seedSession(t *testing.T, sub, email, name, picture string, approved, isChild bool) (*auth.User, *http.Cookie) {
	t.Helper()
	ctx := context.Background()
	if approved && !strings.EqualFold(email, e.cfg.AdminEmail) {
		if _, err := e.store.UpsertPreapprovedEmail(ctx, email, isChild, "test-seed"); err != nil {
			t.Fatalf("UpsertPreapprovedEmail(%s): %v", email, err)
		}
	}
	res, err := e.store.LoginWithGoogleOIDC(ctx, &auth.OIDCClaims{
		Issuer:        "https://accounts.google.com",
		Subject:       sub,
		Email:         email,
		EmailVerified: true,
		DisplayName:   name,
		Picture:       picture,
	}, e.cfg.AdminEmail, "test-ua")
	if err != nil {
		t.Fatalf("LoginWithGoogleOIDC(%s): %v", email, err)
	}
	cookie := &http.Cookie{
		Name:  auth.SessionCookieName,
		Value: res.Token,
	}
	return &res.User, cookie
}

func (e *testAPIEnv) doJSON(t *testing.T, method, path string, body any, cookie *http.Cookie, headers map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var buf bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&buf).Encode(body); err != nil {
			t.Fatalf("encode request body: %v", err)
		}
	}

	req := httptest.NewRequest(method, path, &buf)
	if method != http.MethodGet && method != http.MethodHead && method != http.MethodOptions {
		req.Header.Set("Origin", testPublicBaseURL)
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	if cookie != nil {
		req.AddCookie(cookie)
	}

	rec := httptest.NewRecorder()
	e.handler.ServeHTTP(rec, req)
	return rec
}

func extractSessionCookie(t *testing.T, rec *httptest.ResponseRecorder) *http.Cookie {
	t.Helper()
	for _, c := range rec.Result().Cookies() {
		if c.Name == auth.SessionCookieName {
			return c
		}
	}
	t.Fatalf("expected %s cookie in response", auth.SessionCookieName)
	return nil
}

func TestProvidersAndPendingDeniedGating(t *testing.T) {
	env := newTestAPIEnv(t, nil)

	// Providers endpoint reports OIDC disabled by default when unconfigured.
	rec := env.doJSON(t, http.MethodGet, "/api/v1/auth/providers", nil, nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("providers status = %d, body=%s", rec.Code, rec.Body.String())
	}
	var providers authProvidersResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &providers); err != nil {
		t.Fatalf("decode providers: %v", err)
	}
	if providers.OIDCEnabled {
		t.Fatalf("expected oidcEnabled=false by default")
	}

	// Unknown user signs in -> pending.
	pendingUser, pendingCookie := env.seedSession(t, "sub-pending", "cousin@example.com", "Cousin", "", false, false)
	if pendingUser.Status != auth.StatusPending {
		t.Fatalf("expected pending status, got %s", pendingUser.Status)
	}

	// Pending user can still GET/PATCH /api/v1/me.
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/me", nil, pendingCookie, nil); rec.Code != http.StatusOK {
		t.Fatalf("pending GET /api/v1/me = %d, want 200", rec.Code)
	}
	if rec := env.doJSON(t, http.MethodPatch, "/api/v1/me", map[string]any{"nickname": "Sunny"}, pendingCookie, nil); rec.Code != http.StatusOK {
		t.Fatalf("pending PATCH /api/v1/me = %d, want 200", rec.Code)
	}

	// Pending user receives 403 account_pending on gated routes.
	gated := []string{
		"/api/v1/puzzles/daily?date=2026-12-20&difficulty=easy",
		"/api/v1/sync/me",
		"/api/v1/leaderboards/daily?date=2026-12-20&difficulty=easy",
		"/api/v1/challenges",
		"/api/v1/rooms",
	}
	for _, p := range gated {
		r := env.doJSON(t, http.MethodGet, p, nil, pendingCookie, nil)
		if r.Code != http.StatusForbidden {
			t.Fatalf("pending GET %s = %d, want 403 (body=%s)", p, r.Code, r.Body.String())
		}
		var errResp ErrorResponse
		if err := json.Unmarshal(r.Body.Bytes(), &errResp); err != nil || errResp.Error.Code != "account_pending" {
			t.Fatalf("expected account_pending for %s, got %s", p, r.Body.String())
		}
	}

	// Admin denies user -> 403 account_denied on gated routes.
	_, adminCookie := env.seedSession(t, "sub-admin", testAdminEmail, "Admin", "", true, false)
	denyRec := env.doJSON(t, http.MethodPatch, "/api/v1/admin/users/"+pendingUser.ID, map[string]any{"status": "denied"}, adminCookie, nil)
	if denyRec.Code != http.StatusOK {
		t.Fatalf("admin deny = %d, body=%s", denyRec.Code, denyRec.Body.String())
	}
	deniedRec := env.doJSON(t, http.MethodGet, "/api/v1/rooms", nil, pendingCookie, nil)
	if deniedRec.Code != http.StatusForbidden || !strings.Contains(deniedRec.Body.String(), "account_denied") {
		t.Fatalf("expected 403 account_denied, got %d %s", deniedRec.Code, deniedRec.Body.String())
	}

	// Logout clears session cleanly even while denied.
	if rec := env.doJSON(t, http.MethodPost, "/api/v1/auth/logout", nil, pendingCookie, nil); rec.Code != http.StatusOK {
		t.Fatalf("logout status = %d, want 200", rec.Code)
	}
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/me", nil, pendingCookie, nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after logout, got %d", rec.Code)
	}
}

func TestAdminEndpointsLastAdminAndAvatarProxyCache(t *testing.T) {
	var upstreamHits atomic.Int32
	fakePNG := []byte("\x89PNG\r\n\x1a\nfake-image-bytes")
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		upstreamHits.Add(1)
		w.Header().Set("Content-Type", "image/png")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(fakePNG)
	}))
	defer upstream.Close()

	env := newTestAPIEnvWithClient(t, upstream.Client(), nil)
	admin, adminCookie := env.seedSession(t, "sub-admin", testAdminEmail, "Admin", upstream.URL+"/avatar.png", true, false)
	member, memberCookie := env.seedSession(t, "sub-member", "member@family.example", "Member", "", true, false)

	// Non-admin receives 403 on admin endpoints.
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/admin/users", nil, memberCookie, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("member GET /api/v1/admin/users = %d, want 403", rec.Code)
	}

	// Admin lists users & preapproves email.
	if rec := env.doJSON(t, http.MethodPost, "/api/v1/admin/preapprove", map[string]any{
		"email":   "kid@family.example",
		"isChild": true,
	}, adminCookie, nil); rec.Code != http.StatusCreated {
		t.Fatalf("preapprove = %d, body=%s", rec.Code, rec.Body.String())
	}
	listRec := env.doJSON(t, http.MethodGet, "/api/v1/admin/users", nil, adminCookie, nil)
	if listRec.Code != http.StatusOK || !strings.Contains(listRec.Body.String(), "kid@family.example") {
		t.Fatalf("admin list users = %d, body=%s", listRec.Code, listRec.Body.String())
	}
	if rec := env.doJSON(t, http.MethodDelete, "/api/v1/admin/preapprove/kid%40family.example", nil, adminCookie, nil); rec.Code != http.StatusOK {
		t.Fatalf("delete preapprove = %d, body=%s", rec.Code, rec.Body.String())
	}

	// Last-admin lockout protection returns 409 last_admin.
	demoteRec := env.doJSON(t, http.MethodPatch, "/api/v1/admin/users/"+admin.ID, map[string]any{"role": "member"}, adminCookie, nil)
	if demoteRec.Code != http.StatusConflict || !strings.Contains(demoteRec.Body.String(), "last_admin") {
		t.Fatalf("expected 409 last_admin, got %d %s", demoteRec.Code, demoteRec.Body.String())
	}

	// Avatar proxy caches upstream bytes for 24h.
	av1 := env.doJSON(t, http.MethodGet, "/api/v1/users/"+admin.ID+"/avatar", nil, memberCookie, nil)
	if av1.Code != http.StatusOK {
		t.Fatalf("avatar proxy 1 = %d, body=%s", av1.Code, av1.Body.String())
	}
	if got := av1.Header().Get("Cache-Control"); got != "private, no-store" {
		t.Fatalf("Cache-Control = %q, want private, no-store", got)
	}
	if !bytes.Equal(av1.Body.Bytes(), fakePNG) {
		t.Fatalf("avatar body mismatch")
	}
	av2 := env.doJSON(t, http.MethodGet, "/api/v1/users/"+admin.ID+"/avatar", nil, memberCookie, nil)
	if av2.Code != http.StatusOK || !bytes.Equal(av2.Body.Bytes(), fakePNG) {
		t.Fatalf("avatar proxy 2 failed: %d", av2.Code)
	}
	if hits := upstreamHits.Load(); hits != 1 {
		t.Fatalf("expected 1 upstream fetch (cached), got %d", hits)
	}

	// Switching avatarSource to preset removes avatarUrl from /api/v1/me.
	switchRec := env.doJSON(t, http.MethodPatch, "/api/v1/me", map[string]any{
		"avatarSource":   "preset",
		"presetAvatarId": "fox",
		"accent":         "teal",
	}, adminCookie, nil)
	if switchRec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/v1/me = %d, body=%s", switchRec.Code, switchRec.Body.String())
	}
	if strings.Contains(switchRec.Body.String(), "avatarUrl") {
		t.Fatalf("expected avatarUrl omitted when avatarSource=preset, got %s", switchRec.Body.String())
	}
	if member.ID == "" {
		t.Fatalf("member ID should not be empty")
	}

	// Pending user cannot fetch another user's avatar (403), but can fetch their own.
	pendingUser, pendingCookie := env.seedSession(t, "sub-pend-av", "pend-av@other.example", "PendingAv", upstream.URL+"/avatar.png", false, false)
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/users/"+member.ID+"/avatar", nil, pendingCookie, nil); rec.Code != http.StatusForbidden {
		t.Fatalf("pending GET other avatar = %d, want 403", rec.Code)
	}
	if rec := env.doJSON(t, http.MethodGet, "/api/v1/users/"+pendingUser.ID+"/avatar", nil, pendingCookie, nil); rec.Code != http.StatusOK {
		t.Fatalf("pending GET own avatar = %d, want 200", rec.Code)
	}

	// Upstream image/svg+xml avatar response is rejected with 502 invalid_avatar_content.
	svgUpstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "image/svg+xml")
		_, _ = w.Write([]byte(`<svg xmlns="http://www.w3.org/2000/svg"></svg>`))
	}))
	defer svgUpstream.Close()
	svgEnv := newTestAPIEnvWithClient(t, svgUpstream.Client(), nil)
	svgUser, svgCookie := svgEnv.seedSession(t, "sub-svg", testAdminEmail, "SvgAdmin", svgUpstream.URL+"/bad.svg", true, false)
	if rec := svgEnv.doJSON(t, http.MethodGet, "/api/v1/users/"+svgUser.ID+"/avatar", nil, svgCookie, nil); rec.Code != http.StatusBadGateway {
		t.Fatalf("svg avatar status = %d, want 502", rec.Code)
	}

	// Default production client rejects non-Google avatar hosts and HTTP schemes with 404.
	defaultEnv := newTestAPIEnv(t, nil)
	evilUser, evilCookie := defaultEnv.seedSession(t, "sub-evil", testAdminEmail, "EvilAdmin", "https://evil.example/a.png", true, false)
	if rec := defaultEnv.doJSON(t, http.MethodGet, "/api/v1/users/"+evilUser.ID+"/avatar", nil, evilCookie, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("non-google avatar host status = %d, want 404", rec.Code)
	}
	httpUser, httpCookie := defaultEnv.seedSession(t, "sub-http", "http@family.example", "HttpMember", "http://127.0.0.1/a.png", true, false)
	if rec := defaultEnv.doJSON(t, http.MethodGet, "/api/v1/users/"+httpUser.ID+"/avatar", nil, httpCookie, nil); rec.Code != http.StatusNotFound {
		t.Fatalf("http avatar scheme status = %d, want 404", rec.Code)
	}

	// Verify avatarCache evicts expired entries on get and set.
	c := newAvatarCache()
	base := time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)
	c.set("k1", cachedAvatar{contentType: "image/png", data: []byte{1}, expiresAt: base.Add(time.Minute)}, base)
	c.set("k2", cachedAvatar{contentType: "image/png", data: []byte{2}, expiresAt: base.Add(2 * time.Minute)}, base)
	if _, ok := c.get("k1", base.Add(90*time.Second)); ok {
		t.Fatal("expected k1 expired")
	}
	if c.len() != 1 {
		t.Fatalf("expected k1 evicted on get, len=%d", c.len())
	}
	c.set("k3", cachedAvatar{contentType: "image/png", data: []byte{3}, expiresAt: base.Add(10 * time.Minute)}, base.Add(3*time.Minute))
	if c.len() != 1 {
		t.Fatalf("expected k2 evicted on set, len=%d", c.len())
	}
}

func TestTestAuthEndpointGating(t *testing.T) {
	// Disabled by default -> 404 on /api/v1/auth/test-login and oidcEnabled=false.
	disabledEnv := newTestAPIEnv(t, nil)
	rec := disabledEnv.doJSON(t, http.MethodPost, "/api/v1/auth/test-login", map[string]any{
		"email": testAdminEmail,
		"name":  "Admin",
	}, nil, map[string]string{"Origin": testPublicBaseURL})
	if rec.Code != http.StatusNotFound {
		t.Fatalf("expected 404 when HEARTHSIDE_TEST_AUTH is disabled, got %d body=%s", rec.Code, rec.Body.String())
	}
	provDisabled := disabledEnv.doJSON(t, http.MethodGet, "/api/v1/auth/providers", nil, nil, nil)
	if provDisabled.Code != http.StatusOK || !strings.Contains(provDisabled.Body.String(), `"oidcEnabled":false`) {
		t.Fatalf("expected oidcEnabled=false when test auth disabled, got %d body=%s", provDisabled.Code, provDisabled.Body.String())
	}

	// Enabled -> signs in admin, preapproved child, and pending user with session cookies.
	enabledEnv := newTestAPIEnv(t, func(cfg *config.Config) {
		cfg.TestAuthEnabled = true
	})
	provEnabled := enabledEnv.doJSON(t, http.MethodGet, "/api/v1/auth/providers", nil, nil, nil)
	if provEnabled.Code != http.StatusOK || !strings.Contains(provEnabled.Body.String(), `"oidcEnabled":true`) {
		t.Fatalf("expected oidcEnabled=true when test auth enabled, got %d body=%s", provEnabled.Code, provEnabled.Body.String())
	}

	adminRec := enabledEnv.doJSON(t, http.MethodPost, "/api/v1/auth/test-login", map[string]any{
		"email": testAdminEmail,
		"name":  "Admin",
	}, nil, map[string]string{"Origin": testPublicBaseURL})
	if adminRec.Code != http.StatusOK {
		t.Fatalf("test-login admin = %d body=%s", adminRec.Code, adminRec.Body.String())
	}
	var adminPayload struct {
		User auth.User `json:"user"`
	}
	if err := json.Unmarshal(adminRec.Body.Bytes(), &adminPayload); err != nil {
		t.Fatalf("decode admin user: %v", err)
	}
	if adminPayload.User.Role != auth.RoleAdmin || adminPayload.User.Status != auth.StatusApproved {
		t.Fatalf("unexpected admin user: %+v", adminPayload.User)
	}
	adminCookies := adminRec.Result().Cookies()
	if len(adminCookies) == 0 {
		t.Fatalf("expected session cookie from test-login")
	}

	// Pre-approve a child email, then sign in via test-login.
	preRec := enabledEnv.doJSON(t, http.MethodPost, "/api/v1/admin/preapprove", map[string]any{
		"email":   "child@family.example",
		"isChild": true,
	}, adminCookies[0], map[string]string{"Origin": testPublicBaseURL})
	if preRec.Code != http.StatusCreated && preRec.Code != http.StatusOK {
		t.Fatalf("preapprove = %d body=%s", preRec.Code, preRec.Body.String())
	}
	childRec := enabledEnv.doJSON(t, http.MethodPost, "/api/v1/auth/test-login", map[string]any{
		"email": "child@family.example",
		"name":  "Kid",
	}, nil, map[string]string{"Origin": testPublicBaseURL})
	if childRec.Code != http.StatusOK {
		t.Fatalf("test-login child = %d body=%s", childRec.Code, childRec.Body.String())
	}
	var childPayload struct {
		User auth.User `json:"user"`
	}
	if err := json.Unmarshal(childRec.Body.Bytes(), &childPayload); err != nil {
		t.Fatalf("decode child user: %v", err)
	}
	if childPayload.User.Status != auth.StatusApproved || !childPayload.User.IsChild {
		t.Fatalf("expected approved child user, got %+v", childPayload.User)
	}

	// Unknown email -> pending user.
	pendingRec := enabledEnv.doJSON(t, http.MethodPost, "/api/v1/auth/test-login", map[string]any{
		"email": "guest@other.example",
		"name":  "Guest",
	}, nil, map[string]string{"Origin": testPublicBaseURL})
	if pendingRec.Code != http.StatusOK {
		t.Fatalf("test-login pending = %d body=%s", pendingRec.Code, pendingRec.Body.String())
	}
	var pendingPayload struct {
		User auth.User `json:"user"`
	}
	if err := json.Unmarshal(pendingRec.Body.Bytes(), &pendingPayload); err != nil {
		t.Fatalf("decode pending user: %v", err)
	}
	if pendingPayload.User.Status != auth.StatusPending {
		t.Fatalf("expected pending status, got %+v", pendingPayload.User)
	}

	// TestAuthEnabled=true is NOT mounted when CookieSecure=true or PublicBaseURL is non-loopback.
	for _, tc := range []struct {
		name   string
		secure bool
		base   string
	}{
		{name: "cookie secure", secure: true, base: testPublicBaseURL},
		{name: "non-loopback", secure: false, base: "https://hearthside.example.com"},
	} {
		guardedEnv := newTestAPIEnv(t, func(cfg *config.Config) {
			cfg.TestAuthEnabled = true
			cfg.CookieSecure = tc.secure
			cfg.PublicBaseURL = tc.base
		})
		gRec := guardedEnv.doJSON(t, http.MethodPost, "/api/v1/auth/test-login", map[string]any{
			"email": testAdminEmail,
			"name":  "Admin",
		}, nil, map[string]string{"Origin": tc.base})
		if gRec.Code != http.StatusNotFound {
			t.Fatalf("%s: expected 404 for guarded test-login, got %d", tc.name, gRec.Code)
		}
	}
}
