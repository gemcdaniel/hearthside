package httpapi

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/db"
)

type mockOIDCIdentity struct {
	Subject       string
	Email         string
	EmailVerified bool
	Name          string
	ForceNonce    string
}

type mockOIDCServer struct {
	server *httptest.Server
	key    *rsa.PrivateKey
	kid    string

	mu           sync.Mutex
	nextIdentity mockOIDCIdentity
	codes        map[string]mockOIDCCode
	tokenCalls   int
}

type mockOIDCCode struct {
	Challenge       string
	ChallengeMethod string
	Nonce           string
	Identity        mockOIDCIdentity
}

func newMockOIDCServer(t *testing.T) *mockOIDCServer {
	t.Helper()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatalf("generate RSA key: %v", err)
	}

	m := &mockOIDCServer{
		key:   key,
		kid:   "test-key-1",
		codes: make(map[string]mockOIDCCode),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		WriteJSON(w, http.StatusOK, map[string]any{
			"issuer":                                m.server.URL,
			"authorization_endpoint":                m.server.URL + "/authorize",
			"token_endpoint":                        m.server.URL + "/token",
			"jwks_uri":                              m.server.URL + "/jwks",
			"response_types_supported":              []string{"code"},
			"subject_types_supported":               []string{"public"},
			"id_token_signing_alg_values_supported": []string{"RS256"},
		})
	})

	mux.HandleFunc("GET /jwks", func(w http.ResponseWriter, _ *http.Request) {
		n := base64.RawURLEncoding.EncodeToString(m.key.N.Bytes())
		eBytes := big.NewInt(int64(m.key.E)).Bytes()
		e := base64.RawURLEncoding.EncodeToString(eBytes)
		WriteJSON(w, http.StatusOK, map[string]any{
			"keys": []map[string]any{
				{
					"kty": "RSA",
					"use": "sig",
					"alg": "RS256",
					"kid": m.kid,
					"n":   n,
					"e":   e,
				},
			},
		})
	})

	mux.HandleFunc("GET /authorize", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		state := q.Get("state")
		redirectURI := q.Get("redirect_uri")

		m.mu.Lock()
		code, _ := auth.GenerateToken()
		m.codes[code] = mockOIDCCode{
			Challenge:       q.Get("code_challenge"),
			ChallengeMethod: q.Get("code_challenge_method"),
			Nonce:           q.Get("nonce"),
			Identity:        m.nextIdentity,
		}
		m.mu.Unlock()

		u, err := url.Parse(redirectURI)
		if err != nil {
			http.Error(w, "bad redirect_uri", http.StatusBadRequest)
			return
		}
		rq := u.Query()
		rq.Set("code", code)
		rq.Set("state", state)
		u.RawQuery = rq.Encode()
		http.Redirect(w, r, u.String(), http.StatusFound)
	})

	mux.HandleFunc("POST /token", func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseForm(); err != nil {
			http.Error(w, "bad form", http.StatusBadRequest)
			return
		}
		code := r.FormValue("code")
		verifier := r.FormValue("code_verifier")

		m.mu.Lock()
		entry, ok := m.codes[code]
		if ok {
			delete(m.codes, code)
		}
		m.tokenCalls++
		m.mu.Unlock()

		if !ok {
			http.Error(w, "unknown code", http.StatusBadRequest)
			return
		}
		if entry.ChallengeMethod != "S256" {
			http.Error(w, "expected PKCE S256", http.StatusBadRequest)
			return
		}
		sum := sha256.Sum256([]byte(verifier))
		if base64.RawURLEncoding.EncodeToString(sum[:]) != entry.Challenge {
			http.Error(w, "PKCE verifier mismatch", http.StatusBadRequest)
			return
		}

		nonce := entry.Nonce
		if entry.Identity.ForceNonce != "" {
			nonce = entry.Identity.ForceNonce
		}

		now := time.Now().UTC()
		idToken := m.signJWT(t, map[string]any{
			"iss":            m.server.URL,
			"sub":            entry.Identity.Subject,
			"aud":            "hearthside-test-client",
			"exp":            now.Add(5 * time.Minute).Unix(),
			"iat":            now.Unix(),
			"nonce":          nonce,
			"email":          entry.Identity.Email,
			"email_verified": entry.Identity.EmailVerified,
			"name":           entry.Identity.Name,
		})

		WriteJSON(w, http.StatusOK, map[string]any{
			"access_token": "mock-access-token",
			"token_type":   "Bearer",
			"expires_in":   3600,
			"id_token":     idToken,
		})
	})

	m.server = httptest.NewServer(mux)
	t.Cleanup(m.server.Close)
	return m
}

func (m *mockOIDCServer) setIdentity(id mockOIDCIdentity) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.nextIdentity = id
}

func (m *mockOIDCServer) signJWT(t *testing.T, claims map[string]any) string {
	t.Helper()
	headerBytes, err := json.Marshal(map[string]any{
		"alg": "RS256",
		"typ": "JWT",
		"kid": m.kid,
	})
	if err != nil {
		t.Fatalf("marshal jwt header: %v", err)
	}
	payloadBytes, err := json.Marshal(claims)
	if err != nil {
		t.Fatalf("marshal jwt payload: %v", err)
	}

	signingInput := base64.RawURLEncoding.EncodeToString(headerBytes) + "." + base64.RawURLEncoding.EncodeToString(payloadBytes)
	digest := sha256.Sum256([]byte(signingInput))
	sig, err := rsa.SignPKCS1v15(rand.Reader, m.key, crypto.SHA256, digest[:])
	if err != nil {
		t.Fatalf("sign jwt: %v", err)
	}
	return signingInput + "." + base64.RawURLEncoding.EncodeToString(sig)
}

func runOIDCBrowserFlow(t *testing.T, apiHandler http.Handler, startPath string) (*httptest.ResponseRecorder, string) {
	t.Helper()
	startReq := httptest.NewRequest(http.MethodGet, startPath, nil)
	startRec := httptest.NewRecorder()
	apiHandler.ServeHTTP(startRec, startReq)
	if startRec.Code != http.StatusFound {
		return startRec, ""
	}

	authLocation := startRec.Header().Get("Location")
	idpClient := &http.Client{
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	idpResp, err := idpClient.Get(authLocation)
	if err != nil {
		t.Fatalf("GET mock IdP authorize failed: %v", err)
	}
	_ = idpResp.Body.Close()
	if idpResp.StatusCode != http.StatusFound {
		t.Fatalf("IdP authorize status = %d, want 302", idpResp.StatusCode)
	}

	callbackURL := idpResp.Header.Get("Location")
	cbReq := httptest.NewRequest(http.MethodGet, callbackURL, nil)
	cbRec := httptest.NewRecorder()
	apiHandler.ServeHTTP(cbRec, cbReq)
	return cbRec, callbackURL
}

func TestOIDCDisabledReturns404(t *testing.T) {
	env := newTestAPIEnv(t, nil)
	req := httptest.NewRequest(http.MethodGet, "/api/v1/auth/oidc/start", nil)
	rec := httptest.NewRecorder()
	env.handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotFound {
		t.Fatalf("disabled OIDC start = %d, want 404", rec.Code)
	}
}

func TestOIDCEndToEndWithMockProvider(t *testing.T) {
	idp := newMockOIDCServer(t)

	ctx := context.Background()
	database, err := db.Open(ctx, filepath.Join(t.TempDir(), "oidc.db"))
	if err != nil {
		t.Fatalf("db.Open failed: %v", err)
	}
	defer func() {
		_ = database.Close()
	}()
	if err := db.Migrate(ctx, database); err != nil {
		t.Fatalf("db.Migrate failed: %v", err)
	}

	// API starts cleanly without blocking on OIDC discovery (lazy discovery).
	cfg := config.Config{
		Addr:          config.DefaultAddr,
		PublicBaseURL: testPublicBaseURL,
		AdminEmail:    "sso-owner@example.com",
		CookieSecure:  false,
		LogLevel:      config.DefaultLogLevel,
		OIDC: config.OIDCConfig{
			IssuerURL:    idp.server.URL,
			ClientID:     "hearthside-test-client",
			ClientSecret: "test-client-secret",
			ProviderName: "Family SSO",
			Scopes:       []string{"openid", "profile", "email"},
		},
	}
	handler := NewHandler(Dependencies{
		DB:             database,
		Config:         cfg,
		OIDCHTTPClient: idp.server.Client(),
	})

	// 1. Providers reports OIDC enabled with custom provider name.
	provRec := httptest.NewRecorder()
	handler.ServeHTTP(provRec, httptest.NewRequest(http.MethodGet, "/api/v1/auth/providers", nil))
	if !strings.Contains(provRec.Body.String(), `"oidcEnabled":true`) || !strings.Contains(provRec.Body.String(), `"oidcProviderName":"Family SSO"`) {
		t.Fatalf("unexpected providers body: %s", provRec.Body.String())
	}

	// 2. First sign-in with HEARTHSIDE_ADMIN_EMAIL bootstraps approved admin.
	idp.setIdentity(mockOIDCIdentity{
		Subject:       "sub-owner",
		Email:         "sso-owner@example.com",
		EmailVerified: true,
		Name:          "SSO Owner",
	})
	cbRec, cbURL := runOIDCBrowserFlow(t, handler, "/api/v1/auth/oidc/start")
	if cbRec.Code != http.StatusFound || cbRec.Header().Get("Location") != "/" {
		t.Fatalf("OIDC admin callback status=%d loc=%q body=%s", cbRec.Code, cbRec.Header().Get("Location"), cbRec.Body.String())
	}
	ownerCookie := extractSessionCookie(t, cbRec)

	// Replaying the same OIDC state/code callback must be rejected.
	replayRec := httptest.NewRecorder()
	handler.ServeHTTP(replayRec, httptest.NewRequest(http.MethodGet, cbURL, nil))
	if replayRec.Code != http.StatusBadRequest {
		t.Fatalf("replayed OIDC callback status = %d, want 400", replayRec.Code)
	}

	// Verify /me succeeds as approved admin.
	meReq := httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	meReq.AddCookie(ownerCookie)
	meRec := httptest.NewRecorder()
	handler.ServeHTTP(meRec, meReq)
	if meRec.Code != http.StatusOK || !strings.Contains(meRec.Body.String(), `"role":"admin"`) || !strings.Contains(meRec.Body.String(), `"status":"approved"`) {
		t.Fatalf("GET /me after OIDC admin login failed: %d %s", meRec.Code, meRec.Body.String())
	}

	// 3. Returning OIDC user signs in cleanly.
	retRec, _ := runOIDCBrowserFlow(t, handler, "/api/v1/auth/oidc/start?redirect=/play")
	if retRec.Code != http.StatusFound || retRec.Header().Get("Location") != "/play" {
		t.Fatalf("returning OIDC login = %d loc=%q, want 302 /play", retRec.Code, retRec.Header().Get("Location"))
	}

	// 4. Mismatched nonce is rejected with 401.
	idp.setIdentity(mockOIDCIdentity{
		Subject:       "sub-owner",
		Email:         "sso-owner@example.com",
		EmailVerified: true,
		Name:          "SSO Owner",
		ForceNonce:    "tampered-nonce",
	})
	badNonceRec, _ := runOIDCBrowserFlow(t, handler, "/api/v1/auth/oidc/start")
	if badNonceRec.Code != http.StatusUnauthorized {
		t.Fatalf("mismatched nonce status = %d, want 401", badNonceRec.Code)
	}

	// 5. Pre-approved email signs in as approved member with isChild=true.
	preReq := httptest.NewRequest(http.MethodPost, "/api/v1/admin/preapprove", strings.NewReader(`{"email":"kid@example.com","isChild":true}`))
	preReq.Header.Set("Origin", testPublicBaseURL)
	preReq.Header.Set("Content-Type", "application/json")
	preReq.AddCookie(ownerCookie)
	preRec := httptest.NewRecorder()
	handler.ServeHTTP(preRec, preReq)
	if preRec.Code != http.StatusCreated {
		t.Fatalf("preapprove failed: %d %s", preRec.Code, preRec.Body.String())
	}

	idp.setIdentity(mockOIDCIdentity{
		Subject:       "sub-kid",
		Email:         "kid@example.com",
		EmailVerified: true,
		Name:          "Kid Player",
	})
	kidCBRec, _ := runOIDCBrowserFlow(t, handler, "/api/v1/auth/oidc/start")
	if kidCBRec.Code != http.StatusFound {
		t.Fatalf("OIDC preapproved kid login = %d (%s)", kidCBRec.Code, kidCBRec.Body.String())
	}
	kidCookie := extractSessionCookie(t, kidCBRec)
	kidMeReq := httptest.NewRequest(http.MethodGet, "/api/v1/me", nil)
	kidMeReq.AddCookie(kidCookie)
	kidMeRec := httptest.NewRecorder()
	handler.ServeHTTP(kidMeRec, kidMeReq)
	if !strings.Contains(kidMeRec.Body.String(), `"status":"approved"`) || !strings.Contains(kidMeRec.Body.String(), `"isChild":true`) {
		t.Fatalf("unexpected kid /me body: %s", kidMeRec.Body.String())
	}

	// 6. Unknown email signs in with status=pending and gets 403 account_pending on gated routes.
	idp.setIdentity(mockOIDCIdentity{
		Subject:       "sub-stranger",
		Email:         "stranger@example.com",
		EmailVerified: true,
		Name:          "Stranger",
	})
	strangerRec, _ := runOIDCBrowserFlow(t, handler, "/api/v1/auth/oidc/start")
	if strangerRec.Code != http.StatusFound {
		t.Fatalf("stranger OIDC login = %d, want 302", strangerRec.Code)
	}
	strangerCookie := extractSessionCookie(t, strangerRec)
	roomsReq := httptest.NewRequest(http.MethodGet, "/api/v1/rooms", nil)
	roomsReq.AddCookie(strangerCookie)
	roomsRec := httptest.NewRecorder()
	handler.ServeHTTP(roomsRec, roomsReq)
	if roomsRec.Code != http.StatusForbidden || !strings.Contains(roomsRec.Body.String(), "account_pending") {
		t.Fatalf("expected 403 account_pending for stranger, got %d %s", roomsRec.Code, roomsRec.Body.String())
	}
}
