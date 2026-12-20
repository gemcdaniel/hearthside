package httpapi

import (
	"log/slog"
	"net/http"
	"net/url"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
)

type preapproveEmailRequest struct {
	Email   string `json:"email"`
	IsChild bool   `json:"isChild"`
}

func adminListUsersHandler(store *auth.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		resp, err := store.ListAdminUsers(r.Context())
		if err != nil {
			writeAuthError(w, r, logger, "admin list users failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, resp)
	}
}

func adminPreapproveHandler(store *auth.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}

		var req preapproveEmailRequest
		if !decodeJSON(w, r, &req) {
			return
		}

		entry, err := store.UpsertPreapprovedEmail(r.Context(), req.Email, req.IsChild, sc.User.ID)
		if err != nil {
			writeAuthError(w, r, logger, "admin preapprove email failed", err)
			return
		}
		WriteJSON(w, http.StatusCreated, map[string]any{"preapproved": entry})
	}
}

func adminDeletePreapproveHandler(store *auth.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rawEmail := r.PathValue("email")
		decoded, err := url.PathUnescape(rawEmail)
		if err != nil {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "invalid email parameter")
			return
		}

		if err := store.DeletePreapprovedEmail(r.Context(), decoded); err != nil {
			writeAuthError(w, r, logger, "admin delete preapproved email failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
	}
}

func adminUpdateUserHandler(store *auth.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		targetID := r.PathValue("id")
		var req auth.AdminUpdateUserInput
		if !decodeJSON(w, r, &req) {
			return
		}

		updated, err := store.AdminUpdateUser(r.Context(), targetID, req)
		if err != nil {
			writeAuthError(w, r, logger, "admin update user failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{"user": updated})
	}
}
