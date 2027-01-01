package httpapi

import (
	"context"
	"database/sql"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/gemcdaniel/hearthside/engine/sudoku"
	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardrooms"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardstats"
	"github.com/gemcdaniel/hearthside/services/api/internal/challenges"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/leaderboards"
	"github.com/gemcdaniel/hearthside/services/api/internal/puzzles"
	"github.com/gemcdaniel/hearthside/services/api/internal/rooms"
	cloudsync "github.com/gemcdaniel/hearthside/services/api/internal/sync"
)

const healthCheckTimeout = 2 * time.Second

// AppVersion reports the Hearthside API release version.
var AppVersion = "3.3.3"

// Dependencies holds shared runtime collaborators injected into HTTP handlers.
type Dependencies struct {
	DB             *sql.DB
	Logger         *slog.Logger
	Config         config.Config
	Puzzles        *puzzles.Service
	Sync           *cloudsync.Service
	Leaderboards   *leaderboards.Service
	Challenges     *challenges.Service
	Rooms          *rooms.Manager
	CardRooms      *cardrooms.Manager
	OIDCHTTPClient *http.Client
	Now            func() time.Time
}

// HealthResponse represents the payload returned by GET /api/v1/healthz.
type HealthResponse struct {
	Status        string `json:"status"`
	Service       string `json:"service"`
	Version       string `json:"version"`
	EngineVersion string `json:"engineVersion"`
	DB            string `json:"db"`
}

// NewHandler constructs the root HTTP handler with middleware and registered routes.
func NewHandler(deps Dependencies) http.Handler {
	logger := deps.Logger
	if logger == nil {
		logger = slog.New(slog.NewJSONHandler(io.Discard, nil))
	}
	cfg := deps.Config
	if cfg.PublicBaseURL == "" {
		cfg.PublicBaseURL = config.DefaultPublicBaseURL
	}

	var store *auth.Store
	var cardStatsStore *cardstats.Store
	puzzleSvc := deps.Puzzles
	syncSvc := deps.Sync
	lbSvc := deps.Leaderboards
	challengeSvc := deps.Challenges
	roomMgr := deps.Rooms
	cardRoomMgr := deps.CardRooms
	if deps.DB != nil {
		store = auth.NewStore(deps.DB, deps.Now)
		cardStatsStore = cardstats.NewStore(deps.DB, deps.Now)
		if puzzleSvc == nil {
			puzzleSvc = puzzles.NewService(deps.DB, cfg.Puzzles, logger, deps.Now)
		}
		if syncSvc == nil {
			syncSvc = cloudsync.NewService(deps.DB, deps.Now)
		}
		if lbSvc == nil {
			lbSvc = leaderboards.NewService(deps.DB, puzzleSvc, deps.Now)
		}
		if challengeSvc == nil {
			challengeSvc = challenges.NewService(deps.DB, deps.Now)
		}
	}
	if roomMgr == nil {
		roomMgr = rooms.NewManager(rooms.ManagerOptions{
			Logger: logger,
			Now:    deps.Now,
		})
	}
	if cardRoomMgr == nil {
		var takeoverGrace time.Duration
		if cfg.CardTakeoverGraceMs < 0 {
			takeoverGrace = -1
		} else if cfg.CardTakeoverGraceMs > 0 {
			takeoverGrace = time.Duration(cfg.CardTakeoverGraceMs) * time.Millisecond
		}
		cardRoomMgr = cardrooms.NewManager(cardrooms.ManagerOptions{
			TakeoverGrace: takeoverGrace,
			Logger:        logger,
			Now:           deps.Now,
		})
	}
	if cardStatsStore != nil {
		cardRoomMgr.SetOnMatchFinishedIfUnset(func(ev cardrooms.MatchFinishedEvent) {
			recordOnlineCardMatch(cardStatsStore, logger, ev)
		})
	}
	oidcClient := auth.NewOIDCClient(cfg.OIDC, cfg.PublicBaseURL, deps.OIDCHTTPClient)
	avatars := newAvatarCache()

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/healthz", healthHandler(deps.DB))

	testAuthAllowed := cfg.TestAuthEnabled && !cfg.CookieSecure && config.IsLoopbackURL(cfg.PublicBaseURL)
	if cfg.AuthInviteOnly && len(cfg.AllAdminEmails()) == 0 {
		logger.Warn("HEARTHSIDE_AUTH_INVITE_ONLY is enabled but HEARTHSIDE_ADMIN_EMAILS is empty; no bootstrap admins configured")
	}

	// Public authentication routes (v3.0.0 Google OIDC-only, D64).
	mux.HandleFunc("GET /api/v1/auth/providers", providersHandler(oidcClient, testAuthAllowed, cfg.PublicBaseURL, cfg.PrivacyContactEmail))
	mux.HandleFunc("POST /api/v1/auth/logout", logoutHandler(store, cfg))
	mux.HandleFunc("GET /api/v1/auth/oidc/start", oidcStartHandler(store, oidcClient, deps.Now, logger))
	mux.HandleFunc("GET /api/v1/auth/oidc/callback", oidcCallbackHandler(store, oidcClient, cfg, logger))
	if testAuthAllowed {
		logger.Warn("test-auth endpoint enabled for local loopback testing")
		mux.HandleFunc("POST /api/v1/auth/test-login", testLoginHandler(store, cfg, logger))
	}

	// Authenticated session profile routes (accessible while pending/denied).
	mux.Handle("GET /api/v1/me", requireAuth(store, meHandler(store, cfg)))
	mux.Handle("PATCH /api/v1/me", requireAuth(store, updateMeHandler(store, cfg, logger)))
	mux.Handle("GET /api/v1/auth/me", requireAuth(store, meHandler(store, cfg)))
	mux.Handle("GET /api/v1/users/{id}/avatar", requireAuth(store, userAvatarHandler(store, deps.OIDCHTTPClient, avatars, deps.Now, logger)))

	// Admin-only invite allowlist routes (server-derived from HEARTHSIDE_ADMIN_EMAILS).
	mux.Handle("GET /api/admin/invites", requireEnvAdmin(store, cfg, adminListInvitesHandler(store, cfg, logger)))
	mux.Handle("POST /api/admin/invites", requireEnvAdmin(store, cfg, adminCreateInviteHandler(store, logger)))
	mux.Handle("DELETE /api/admin/invites/{id}", requireEnvAdmin(store, cfg, adminDeleteInviteHandler(store, cfg, logger)))

	// Admin-only family access control routes (D64).
	mux.Handle("GET /api/v1/admin/users", requireAdmin(store, adminListUsersHandler(store, logger)))
	mux.Handle("POST /api/v1/admin/preapprove", requireAdmin(store, adminPreapproveHandler(store, logger)))
	mux.Handle("DELETE /api/v1/admin/preapprove/{email}", requireAdmin(store, adminDeletePreapproveHandler(store, logger)))
	mux.Handle("PATCH /api/v1/admin/users/{id}", requireAdmin(store, adminUpdateUserHandler(store, logger)))

	// Approved-user puzzle bank & Daily Puzzle routes.
	mux.Handle("GET /api/v1/puzzles/daily", requireApproved(store, dailyPuzzleHandler(puzzleSvc, deps.Now, logger)))
	mux.Handle("GET /api/v1/puzzles/bank", requireApproved(store, bankPuzzlesHandler(puzzleSvc, logger)))
	mux.Handle("GET /api/v1/puzzles/{id}", requireApproved(store, getPuzzleByIDHandler(puzzleSvc, logger)))

	// Approved-user cloud sync routes (Phase 5, re-keyed to user_id in v3.0.0).
	mux.Handle("GET /api/v1/sync/me", requireApproved(store, pullSyncHandler(syncSvc, logger)))
	mux.Handle("PUT /api/v1/sync/me/saves/{gameId}/{slot}", requireApproved(store, upsertSaveHandler(syncSvc, logger)))
	mux.Handle("POST /api/v1/sync/me/records/batch", requireApproved(store, upsertRecordsBatchHandler(syncSvc, logger)))
	mux.Handle("PUT /api/v1/sync/me/preferences", requireApproved(store, upsertPreferencesHandler(syncSvc, logger)))

	// Approved-user unified Family leaderboard routes (D64).
	mux.Handle("POST /api/v1/leaderboards/submissions", requireApproved(store, submitLeaderboardResultHandler(lbSvc, logger)))
	mux.Handle("GET /api/v1/leaderboards/daily", requireApproved(store, dailyLeaderboardHandler(lbSvc, logger)))
	mux.Handle("GET /api/v1/leaderboards/puzzles/{puzzleId}", requireApproved(store, puzzleLeaderboardHandler(lbSvc, logger)))
	mux.Handle("GET /api/v1/leaderboards/daily-summary", requireApproved(store, dailySummaryHandler(lbSvc, logger)))
	mux.Handle("GET /api/v1/leaderboards/household/daily-summary", requireApproved(store, dailySummaryHandler(lbSvc, logger)))

	// Approved-user Custom Family Word Challenge routes (Phase 10, Run 4).
	mux.Handle("POST /api/v1/challenges", requireApproved(store, createChallengeHandler(challengeSvc, logger)))
	mux.Handle("GET /api/v1/challenges", requireApproved(store, listChallengesHandler(challengeSvc, logger)))
	mux.Handle("GET /api/v1/challenges/{id}", requireApproved(store, getChallengeHandler(challengeSvc, logger)))
	mux.Handle("POST /api/v1/challenges/{id}/guesses", requireApproved(store, submitChallengeGuessHandler(challengeSvc, logger)))
	mux.Handle("DELETE /api/v1/challenges/{id}", requireApproved(store, archiveChallengeHandler(challengeSvc, logger)))

	// Approved-user real-time head-to-head room routes (Phase 9).
	mux.Handle("GET /api/v1/rooms", requireApproved(store, listRoomsHandler(roomMgr)))
	mux.Handle("POST /api/v1/rooms", requireApproved(store, createRoomHandler(roomMgr, logger)))
	mux.Handle("GET /api/v1/rooms/{code}", requireApproved(store, getRoomSummaryHandler(roomMgr, logger)))
	mux.Handle("GET /api/v1/ws/rooms/{code}", requireApproved(store, wsRoomHandler(roomMgr, cfg.PublicBaseURL, logger)))

	// Approved-user mixed Human + CPU multiplayer card room routes (Phase 17, Run 3; Phase 28, Run 1).
	mux.Handle("GET /api/v1/card-rooms/open", requireApproved(store, listOpenCardRoomsHandler(cardRoomMgr)))
	mux.Handle("POST /api/v1/card-rooms", requireApproved(store, createCardRoomHandler(cardRoomMgr, logger)))
	mux.Handle("GET /api/v1/card-rooms/{code}", requireApproved(store, getCardRoomSummaryHandler(cardRoomMgr, logger)))
	mux.Handle("POST /api/v1/card-rooms/{code}/seats/{seatIndex}/takeover-cpu", requireApproved(store, takeoverCardRoomSeatHandler(cardRoomMgr, logger)))
	mux.Handle("GET /api/v1/card-rooms/{code}/ws", requireApproved(store, wsCardRoomHandler(cardRoomMgr, cfg.PublicBaseURL, logger)))

	// Approved-user card game stats & Family Card Room standings (Phase 28, Run 1 / D76).
	mux.Handle("POST /api/v1/card-stats/record", requireApproved(store, recordCardStatsHandler(cardStatsStore, logger)))
	mux.Handle("GET /api/v1/leaderboards/cards", requireApproved(store, cardLeaderboardHandler(cardStatsStore, logger)))

	// Approved-user Klondike Solitaire stats & Daily Solitaire leaderboard (Phase 34).
	mux.Handle("POST /api/v1/solitaire/record", requireApproved(store, recordSolitaireHandler(cardStatsStore, logger)))
	mux.Handle("GET /api/v1/solitaire/stats", requireApproved(store, solitaireStatsHandler(cardStatsStore, deps.Now, logger)))
	mux.Handle("GET /api/v1/leaderboards/solitaire/daily", requireApproved(store, solitaireDailyLeaderboardHandler(cardStatsStore, deps.Now, logger)))

	// Approved-user FreeCell stats & Daily FreeCell leaderboard (Phase 39).
	mux.Handle("POST /api/v1/freecell/record", requireApproved(store, recordFreeCellHandler(cardStatsStore, logger)))
	mux.Handle("GET /api/v1/freecell/stats", requireApproved(store, freeCellStatsHandler(cardStatsStore, deps.Now, logger)))
	mux.Handle("GET /api/v1/leaderboards/freecell/daily", requireApproved(store, freeCellDailyLeaderboardHandler(cardStatsStore, deps.Now, logger)))

	// Strict /api boundary so unmatched API paths never fall through to SPA index.html.
	mux.HandleFunc("/api", apiNotFoundHandler)
	mux.HandleFunc("/api/", apiNotFoundHandler)

	if cfg.WebDir != "" {
		mux.Handle("/", newStaticPWAHandler(cfg.WebDir, cfg.PublicBaseURL, cfg.PrivacyContactEmail))
	}

	return RequestIDMiddleware(
		SecurityHeadersMiddleware(
			cfg.CookieSecure,
			LoggingMiddleware(
				logger,
				RecoveryMiddleware(
					logger,
					RateLimitMiddleware(
						cfg,
						deps.Now,
						CSRFMiddleware(cfg.PublicBaseURL, pathTraversalGuard(mux)),
					),
				),
			),
		),
	)
}

func healthHandler(database *sql.DB) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), healthCheckTimeout)
		defer cancel()

		resp := HealthResponse{
			Status:        "ok",
			Service:       "hearthside-api",
			Version:       AppVersion,
			EngineVersion: sudoku.Version(),
			DB:            "ok",
		}

		if database == nil {
			resp.Status = "degraded"
			resp.DB = "error"
			WriteJSON(w, http.StatusServiceUnavailable, resp)
			return
		}

		if err := database.PingContext(ctx); err != nil {
			resp.Status = "degraded"
			resp.DB = "error"
			WriteJSON(w, http.StatusServiceUnavailable, resp)
			return
		}

		WriteJSON(w, http.StatusOK, resp)
	}
}
