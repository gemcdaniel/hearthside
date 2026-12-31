package httpapi

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"golang.org/x/oauth2"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
)

type sessionContextKey struct{}

func sessionFromContext(ctx context.Context) (auth.SessionContext, bool) {
	sc, ok := ctx.Value(sessionContextKey{}).(auth.SessionContext)
	return sc, ok
}

func requireAuth(store *auth.Store, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "db_unavailable", "database unavailable")
			return
		}
		cookie, err := r.Cookie(auth.SessionCookieName)
		if err != nil || strings.TrimSpace(cookie.Value) == "" {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		sc, err := store.AuthenticateSession(r.Context(), cookie.Value)
		if err != nil {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		ctx := context.WithValue(r.Context(), sessionContextKey{}, *sc)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

func requireApproved(store *auth.Store, next http.Handler) http.Handler {
	return requireAuth(store, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		switch sc.User.Status {
		case auth.StatusApproved:
			next.ServeHTTP(w, r)
		case auth.StatusDenied:
			WriteError(w, r, http.StatusForbidden, "account_denied", "this account is not permitted to access Hearthside")
		default:
			WriteError(w, r, http.StatusForbidden, "account_pending", "your account is waiting for family admin approval")
		}
	}))
}

func requireAdmin(store *auth.Store, next http.Handler) http.Handler {
	return requireApproved(store, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		if sc.User.Role != auth.RoleAdmin {
			WriteError(w, r, http.StatusForbidden, "forbidden", "admin access required")
			return
		}
		next.ServeHTTP(w, r)
	}))
}

func requireEnvAdmin(store *auth.Store, cfg config.Config, next http.Handler) http.Handler {
	return requireAuth(store, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		if !cfg.IsAdminEmail(sc.User.Email) {
			WriteError(w, r, http.StatusForbidden, "forbidden", "admin access required")
			return
		}
		next.ServeHTTP(w, r)
	}))
}

type authProvidersResponse struct {
	OIDCEnabled         bool   `json:"oidcEnabled"`
	OIDCProviderName    string `json:"oidcProviderName"`
	PublicBaseURL       string `json:"publicBaseUrl,omitempty"`
	PrivacyContactEmail string `json:"privacyContactEmail,omitempty"`
}

func providersHandler(oidcClient *auth.OIDCClient, testAuthEnabled bool, publicBaseURL, privacyContactEmail string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		enabled := oidcClient.Enabled()
		providerName := oidcClient.ProviderName()
		if !enabled && testAuthEnabled {
			enabled = true
			providerName = "Google"
		}
		WriteJSON(w, http.StatusOK, authProvidersResponse{
			OIDCEnabled:         enabled,
			OIDCProviderName:    providerName,
			PublicBaseURL:       strings.TrimRight(strings.TrimSpace(publicBaseURL), "/"),
			PrivacyContactEmail: strings.TrimSpace(privacyContactEmail),
		})
	}
}

type testLoginRequest struct {
	Email         string `json:"email"`
	Sub           string `json:"sub"`
	Name          string `json:"name"`
	PictureURL    string `json:"pictureUrl"`
	EmailVerified *bool  `json:"emailVerified,omitempty"`
}

func testLoginHandler(store *auth.Store, cfg config.Config, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "db_unavailable", "database unavailable")
			return
		}
		var req testLoginRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		email := strings.ToLower(strings.TrimSpace(req.Email))
		if email == "" || !strings.Contains(email, "@") {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "valid email is required")
			return
		}
		sub := strings.TrimSpace(req.Sub)
		if sub == "" {
			sub = "test-sub-" + email
		}
		name := strings.TrimSpace(req.Name)
		if name == "" {
			local, _, _ := strings.Cut(email, "@")
			name = local
		}
		emailVerified := true
		if req.EmailVerified != nil {
			emailVerified = *req.EmailVerified
		}
		claims := &auth.OIDCClaims{
			Issuer:        "https://accounts.google.com",
			Subject:       sub,
			Email:         email,
			EmailVerified: emailVerified,
			DisplayName:   name,
			Picture:       strings.TrimSpace(req.PictureURL),
		}
		result, err := store.LoginWithGoogleOIDCWithOptions(r.Context(), claims, auth.OIDCLoginOptions{
			AdminEmail:  cfg.AdminEmail,
			InviteOnly:  cfg.AuthInviteOnly,
			AdminEmails: cfg.AllAdminEmails(),
		}, r.UserAgent())
		if err != nil {
			if errors.Is(err, auth.ErrInviteRequired) {
				logger.Warn("test login rejected: invite_only",
					slog.String("request_id", RequestIDFromContext(r.Context())),
				)
			}
			writeAuthError(w, r, logger, "test login failed", err)
			return
		}
		result.User.IsAdmin = cfg.IsAdminEmail(result.User.Email)
		auth.SetSessionCookie(w, result.Token, cfg.CookieSecure, result.ExpiresAt)
		WriteJSON(w, http.StatusOK, map[string]any{"user": result.User, "isAdmin": result.User.IsAdmin})
	}
}

func logoutHandler(store *auth.Store, cfg config.Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store != nil {
			if cookie, err := r.Cookie(auth.SessionCookieName); err == nil && cookie.Value != "" {
				_ = store.RevokeSession(r.Context(), cookie.Value)
			}
		}
		auth.ClearSessionCookie(w, cfg.CookieSecure)
		WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
}

func meHandler(store *auth.Store, cfg config.Config) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		user, err := store.GetUserByID(r.Context(), sc.User.ID)
		if err != nil {
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to load profile")
			return
		}
		user.IsAdmin = cfg.IsAdminEmail(user.Email)
		WriteJSON(w, http.StatusOK, map[string]any{"user": user, "isAdmin": user.IsAdmin})
	}
}

func updateMeHandler(store *auth.Store, cfg config.Config, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var req auth.SelfUpdateInput
		if !decodeJSON(w, r, &req) {
			return
		}
		user, err := store.UpdateSelf(r.Context(), sc.User.ID, req)
		if err != nil {
			writeAuthError(w, r, logger, "update self failed", err)
			return
		}
		user.IsAdmin = cfg.IsAdminEmail(user.Email)
		WriteJSON(w, http.StatusOK, map[string]any{"user": user, "isAdmin": user.IsAdmin})
	}
}

func oidcStartHandler(store *auth.Store, oidcClient *auth.OIDCClient, nowFn func() time.Time, logger *slog.Logger) http.HandlerFunc {
	if nowFn == nil {
		nowFn = time.Now
	}
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "db_unavailable", "database unavailable")
			return
		}
		if !oidcClient.Enabled() {
			WriteError(w, r, http.StatusNotFound, "oidc_disabled", "Google sign-in is not configured")
			return
		}

		redirectTo := sanitizeRedirectPath(r.URL.Query().Get("redirect"))

		state, err := auth.GenerateToken()
		if err != nil {
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to initialize sign-in")
			return
		}
		nonce, err := auth.GenerateToken()
		if err != nil {
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to initialize sign-in")
			return
		}
		codeVerifier := oauth2.GenerateVerifier()

		authURL, err := oidcClient.StartURL(r.Context(), state, nonce, codeVerifier)
		if err != nil {
			logger.Error("oidc start url failed",
				slog.String("request_id", RequestIDFromContext(r.Context())),
			)
			WriteError(w, r, http.StatusBadGateway, "oidc_discovery_failed", "identity provider unavailable")
			return
		}

		if err := store.SaveOIDCState(r.Context(), state, nonce, codeVerifier, redirectTo, nowFn().Add(auth.OIDCFlowTTL)); err != nil {
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to persist sign-in state")
			return
		}

		http.Redirect(w, r, authURL, http.StatusFound)
	}
}

func oidcCallbackHandler(store *auth.Store, oidcClient *auth.OIDCClient, cfg config.Config, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "db_unavailable", "database unavailable")
			return
		}
		if !oidcClient.Enabled() {
			WriteError(w, r, http.StatusNotFound, "oidc_disabled", "Google sign-in is not configured")
			return
		}

		q := r.URL.Query()
		if errCode := strings.TrimSpace(q.Get("error")); errCode != "" {
			WriteError(w, r, http.StatusBadRequest, "oidc_error", "identity provider returned an authentication error")
			return
		}

		state := strings.TrimSpace(q.Get("state"))
		code := strings.TrimSpace(q.Get("code"))
		if state == "" || code == "" {
			WriteError(w, r, http.StatusBadRequest, "invalid_oidc_callback", "missing state or authorization code")
			return
		}

		flow, err := store.ConsumeOIDCState(r.Context(), state)
		if err != nil {
			WriteError(w, r, http.StatusBadRequest, "invalid_oidc_state", "invalid or expired sign-in state")
			return
		}

		claims, err := oidcClient.ExchangeAndVerify(r.Context(), code, flow.CodeVerifier, flow.Nonce)
		if err != nil {
			logger.Warn("oidc token verification failed",
				slog.String("request_id", RequestIDFromContext(r.Context())),
			)
			WriteError(w, r, http.StatusUnauthorized, "oidc_verification_failed", "failed to verify identity")
			return
		}

		result, err := store.LoginWithGoogleOIDCWithOptions(r.Context(), claims, auth.OIDCLoginOptions{
			AdminEmail:  cfg.AdminEmail,
			InviteOnly:  cfg.AuthInviteOnly,
			AdminEmails: cfg.AllAdminEmails(),
		}, r.UserAgent())
		if err != nil {
			if errors.Is(err, auth.ErrInviteRequired) {
				logger.Warn("oidc sign-in rejected: invite_only",
					slog.String("request_id", RequestIDFromContext(r.Context())),
				)
				http.Redirect(w, r, "/?auth_error=invite_only", http.StatusFound)
				return
			}
			if errors.Is(err, auth.ErrEmailNotVerified) {
				logger.Warn("oidc sign-in rejected: email_not_verified",
					slog.String("request_id", RequestIDFromContext(r.Context())),
				)
				WriteError(w, r, http.StatusForbidden, "email_not_verified", "google email must be verified")
				return
			}
			writeAuthError(w, r, logger, "oidc login failed", err)
			return
		}

		auth.SetSessionCookie(w, result.Token, cfg.CookieSecure, result.ExpiresAt)
		redirectTo := sanitizeRedirectPath(flow.RedirectTo)
		http.Redirect(w, r, redirectTo, http.StatusFound)
	}
}

func sanitizeRedirectPath(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || !strings.HasPrefix(trimmed, "/") || strings.HasPrefix(trimmed, "//") || strings.Contains(trimmed, "\\") {
		return "/"
	}
	return trimmed
}

func writeAuthError(w http.ResponseWriter, r *http.Request, logger *slog.Logger, contextMsg string, err error) {
	switch {
	case errors.Is(err, auth.ErrUnauthorized):
		WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
	case errors.Is(err, auth.ErrForbidden):
		WriteError(w, r, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, auth.ErrAccountPending):
		WriteError(w, r, http.StatusForbidden, "account_pending", "your account is waiting for family admin approval")
	case errors.Is(err, auth.ErrAccountDenied):
		WriteError(w, r, http.StatusForbidden, "account_denied", "this account is not permitted to access Hearthside")
	case errors.Is(err, auth.ErrNotFound):
		WriteError(w, r, http.StatusNotFound, "not_found", "resource not found")
	case errors.Is(err, auth.ErrInviteRequired):
		WriteError(w, r, http.StatusForbidden, "invite_only", "sign-in on this server is invite-only")
	case errors.Is(err, auth.ErrEmailNotVerified):
		WriteError(w, r, http.StatusForbidden, "email_not_verified", "google email must be verified")
	case errors.Is(err, auth.ErrConflict):
		WriteError(w, r, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, auth.ErrLastAdmin):
		WriteError(w, r, http.StatusConflict, "last_admin", err.Error())
	case errors.Is(err, auth.ErrInvalidInput):
		WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
	default:
		logger.Error(contextMsg,
			slog.String("request_id", RequestIDFromContext(r.Context())),
			slog.String("error", err.Error()),
		)
		WriteError(w, r, http.StatusInternalServerError, "internal_error", "internal server error")
	}
}
