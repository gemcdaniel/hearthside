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
	"github.com/gemcdaniel/hearthside/services/api/internal/challenges"
	"github.com/gemcdaniel/hearthside/services/api/internal/config"
	"github.com/gemcdaniel/hearthside/services/api/internal/leaderboards"
	"github.com/gemcdaniel/hearthside/services/api/internal/puzzles"
	"github.com/gemcdaniel/hearthside/services/api/internal/rooms"
	cloudsync "github.com/gemcdaniel/hearthside/services/api/internal/sync"
)

const healthCheckTimeout = 2 * time.Second

// AppVersion reports the Hearthside API release version.
var AppVersion = "2.2.0"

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
	puzzleSvc := deps.Puzzles
	syncSvc := deps.Sync
	lbSvc := deps.Leaderboards
	challengeSvc := deps.Challenges
	roomMgr := deps.Rooms
	if deps.DB != nil {
		store = auth.NewStore(deps.DB, deps.Now)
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
	oidcClient := auth.NewOIDCClient(cfg.OIDC, cfg.PublicBaseURL, deps.OIDCHTTPClient)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/v1/healthz", healthHandler(deps.DB))

	// Public authentication routes.
	mux.HandleFunc("GET /api/v1/auth/providers", providersHandler(store, oidcClient))
	mux.HandleFunc("POST /api/v1/auth/bootstrap", bootstrapHandler(store, cfg, logger))
	mux.HandleFunc("POST /api/v1/auth/register", registerHandler(store, cfg, logger))
	mux.HandleFunc("POST /api/v1/auth/login", loginHandler(store, cfg, logger))
	mux.HandleFunc("POST /api/v1/auth/logout", logoutHandler(store, cfg))
	mux.HandleFunc("GET /api/v1/auth/oidc/start", oidcStartHandler(store, oidcClient, cfg, deps.Now, logger))
	mux.HandleFunc("GET /api/v1/auth/oidc/callback", oidcCallbackHandler(store, oidcClient, cfg, logger))

	// Authenticated household and session routes.
	mux.Handle("GET /api/v1/auth/me", requireAuth(store, meHandler(store)))
	mux.Handle("POST /api/v1/invites", requireAuth(store, createInviteHandler(store, logger)))
	mux.Handle("GET /api/v1/invites", requireAuth(store, listInvitesHandler(store, logger)))
	mux.Handle("DELETE /api/v1/invites/{id}", requireAuth(store, revokeInviteHandler(store, logger)))
	mux.Handle("GET /api/v1/household/profiles", requireAuth(store, listProfilesHandler(store, logger)))
	mux.Handle("POST /api/v1/household/profiles", requireAuth(store, createProfileHandler(store, logger)))
	mux.Handle("PATCH /api/v1/household/profiles/{id}", requireAuth(store, updateProfileHandler(store, logger)))
	mux.Handle("DELETE /api/v1/household/profiles/{id}", requireAuth(store, deleteProfileHandler(store, logger)))

	// Authenticated puzzle bank & Daily Puzzle routes.
	mux.Handle("GET /api/v1/puzzles/daily", requireAuth(store, dailyPuzzleHandler(puzzleSvc, deps.Now, logger)))
	mux.Handle("GET /api/v1/puzzles/bank", requireAuth(store, bankPuzzlesHandler(puzzleSvc, logger)))
	mux.Handle("GET /api/v1/puzzles/{id}", requireAuth(store, getPuzzleByIDHandler(puzzleSvc, logger)))

	// Authenticated household-scoped cloud sync routes (Phase 5).
	mux.Handle("GET /api/v1/sync/profiles/{profileId}", requireAuth(store, pullProfileSyncHandler(syncSvc, logger)))
	mux.Handle("PUT /api/v1/sync/profiles/{profileId}/saves/{gameId}/{slot}", requireAuth(store, upsertSaveHandler(syncSvc, logger)))
	mux.Handle("POST /api/v1/sync/profiles/{profileId}/records/batch", requireAuth(store, upsertRecordsBatchHandler(syncSvc, logger)))
	mux.Handle("PUT /api/v1/sync/profiles/{profileId}/preferences", requireAuth(store, upsertPreferencesHandler(syncSvc, logger)))

	// Authenticated leaderboard routes (Phase 6).
	mux.Handle("POST /api/v1/leaderboards/submissions", requireAuth(store, submitLeaderboardResultHandler(lbSvc, logger)))
	mux.Handle("GET /api/v1/leaderboards/daily", requireAuth(store, dailyLeaderboardHandler(lbSvc, logger)))
	mux.Handle("GET /api/v1/leaderboards/puzzles/{puzzleId}", requireAuth(store, puzzleLeaderboardHandler(lbSvc, logger)))
	mux.Handle("GET /api/v1/leaderboards/household/daily-summary", requireAuth(store, householdDailySummaryHandler(lbSvc, logger)))

	// Authenticated Custom Family Word Challenge routes (Phase 10, Run 4).
	mux.Handle("POST /api/v1/challenges", requireAuth(store, createChallengeHandler(challengeSvc, logger)))
	mux.Handle("GET /api/v1/challenges", requireAuth(store, listChallengesHandler(challengeSvc, logger)))
	mux.Handle("GET /api/v1/challenges/{id}", requireAuth(store, getChallengeHandler(challengeSvc, logger)))
	mux.Handle("POST /api/v1/challenges/{id}/guesses", requireAuth(store, submitChallengeGuessHandler(challengeSvc, logger)))
	mux.Handle("DELETE /api/v1/challenges/{id}", requireAuth(store, archiveChallengeHandler(challengeSvc, logger)))

	// Authenticated real-time head-to-head room routes (Phase 9).
	mux.Handle("GET /api/v1/rooms", requireAuth(store, listRoomsHandler(store, roomMgr, logger)))
	mux.Handle("POST /api/v1/rooms", requireAuth(store, createRoomHandler(store, roomMgr, logger)))
	mux.Handle("GET /api/v1/rooms/{code}", requireAuth(store, getRoomSummaryHandler(store, roomMgr, logger)))
	mux.Handle("GET /api/v1/ws/rooms/{code}", requireAuth(store, wsRoomHandler(store, roomMgr, cfg.PublicBaseURL, logger)))

	// Strict /api boundary so unmatched API paths never fall through to SPA index.html.
	mux.HandleFunc("/api", apiNotFoundHandler)
	mux.HandleFunc("/api/", apiNotFoundHandler)

	if cfg.WebDir != "" {
		mux.Handle("/", newStaticPWAHandler(cfg.WebDir))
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
