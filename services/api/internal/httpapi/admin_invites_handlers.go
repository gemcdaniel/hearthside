package httpapi

import (
	"log/slog"
	"net/http"
	"strconv"

	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
)

type createInviteRequest struct {
	Email string `json:"email"`
	Note  string `json:"note"`
}

type adminInvitesListResponse struct {
	InviteOnly  bool                `json:"inviteOnly"`
	AdminEmails []string            `json:"adminEmails"`
	Invites     []auth.InvitedEmail `json:"invites"`
}

func adminListInvitesHandler(store *auth.Store, cfg config.Config, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		invites, err := store.ListInvitedEmails(r.Context())
		if err != nil {
			writeAuthError(w, r, logger, "admin list invites failed", err)
			return
		}
		adminEmails := cfg.AllAdminEmails()
		WriteJSON(w, http.StatusOK, adminInvitesListResponse{
			InviteOnly:  cfg.AuthInviteOnly,
			AdminEmails: adminEmails,
			Invites:     invites,
		})
	}
}

func adminCreateInviteHandler(store *auth.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var req createInviteRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		invite, err := store.CreateInvitedEmail(r.Context(), req.Email, req.Note, sc.User.Email)
		if err != nil {
			writeAuthError(w, r, logger, "admin create invite failed", err)
			return
		}
		WriteJSON(w, http.StatusCreated, invite)
	}
}

func adminDeleteInviteHandler(store *auth.Store, cfg config.Config, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		rawID := r.PathValue("id")
		id, err := strconv.ParseInt(rawID, 10, 64)
		if err != nil || id <= 0 {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "invite id must be a positive integer")
			return
		}
		revoked, err := store.DeleteInvitedEmail(r.Context(), id, cfg.AllAdminEmails())
		if err != nil {
			writeAuthError(w, r, logger, "admin delete invite failed", err)
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{
			"ok":              true,
			"revokedSessions": revoked,
		})
	}
}
