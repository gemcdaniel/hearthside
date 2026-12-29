package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/gemcdaniel/hearthside/engine/cards"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardrooms"
	"github.com/gemcdaniel/hearthside/services/api/internal/cardstats"
)

type recordCardStatsRequest struct {
	MatchID    string         `json:"matchId"`
	GameID     string         `json:"gameId"`
	Won        bool           `json:"won"`
	Tied       bool           `json:"tied,omitempty"`
	Highlights map[string]int `json:"highlights,omitempty"`
}

func recordCardStatsHandler(store *cardstats.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "card stats service unavailable")
			return
		}
		sc, ok := sessionFromContext(r.Context())
		if !ok {
			WriteError(w, r, http.StatusUnauthorized, "unauthorized", "authentication required")
			return
		}
		var req recordCardStatsRequest
		if !decodeJSON(w, r, &req) {
			return
		}
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(req.MatchID)), "room:") {
			WriteError(w, r, http.StatusBadRequest, "invalid_input", "room: matchId prefix is reserved for server-recorded matches")
			return
		}
		res, err := store.RecordMatch(r.Context(), cardstats.RecordInput{
			MatchID:    req.MatchID,
			UserID:     sc.User.ID,
			GameID:     req.GameID,
			Won:        req.Won,
			Tied:       req.Tied,
			Highlights: req.Highlights,
		})
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("record card stats failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to record card stats")
			return
		}
		WriteJSON(w, http.StatusOK, res)
	}
}

func cardLeaderboardHandler(store *cardstats.Store, logger *slog.Logger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if store == nil {
			WriteError(w, r, http.StatusServiceUnavailable, "service_unavailable", "card stats service unavailable")
			return
		}
		gameID := r.URL.Query().Get("gameId")
		if gameID == "" {
			gameID = "all"
		}
		entries, err := store.Leaderboard(r.Context(), gameID)
		if err != nil {
			if errors.Is(err, cardstats.ErrInvalidInput) {
				WriteError(w, r, http.StatusBadRequest, "invalid_input", err.Error())
				return
			}
			logger.Error("card leaderboard failed", slog.String("request_id", RequestIDFromContext(r.Context())), slog.String("error", err.Error()))
			WriteError(w, r, http.StatusInternalServerError, "internal_error", "failed to load card leaderboard")
			return
		}
		WriteJSON(w, http.StatusOK, map[string]any{
			"gameId":  gameID,
			"entries": entries,
		})
	}
}

func recordOnlineCardMatch(store *cardstats.Store, logger *slog.Logger, ev cardrooms.MatchFinishedEvent) {
	if store == nil || !cardstats.ValidGameID(ev.GameID) || len(ev.Summary) == 0 {
		return
	}
	var sum struct {
		WinnerSeat     int   `json:"winnerSeat"`
		WinnerSeats    []int `json:"winnerSeats"`
		WinnerTeam     int   `json:"winnerTeam"`
		WinnerLane     *int  `json:"winnerLane"`
		Skunks         []int `json:"skunks"`
		DoubleSkunk    []int `json:"doubleSkunks"`
		RummyBonus     []int `json:"rummyBonuses"`
		BigMelds       []int `json:"bigMelds"`
		IsTie          bool  `json:"isTie"`
		TargetScore    int   `json:"targetScore"`
		MoonShots      []int `json:"moonShots"`
		Euchres        []int `json:"euchres"`
		LoneMarches    []int `json:"loneMarches"`
		NilsMade       []int `json:"nilsMade"`
		Gins           []int `json:"gins"`
		Undercuts      []int `json:"undercuts"`
		KingsCrowned   []int `json:"kingsCrowned"`
		MultiJumps     []int `json:"multiJumps"`
		CornersTaken   []int `json:"cornersTaken"`
		BigFlips       []int `json:"bigFlips"`
		ExtraTurns     []int `json:"extraTurns"`
		Captures       []int `json:"captures"`
		Gammons        []int `json:"gammons"`
		Backgammons    []int `json:"backgammons"`
		BarHits        []int `json:"barHits"`
		Checkmates     []int `json:"checkmates"`
		Promotions     []int `json:"promotions"`
		Castles        []int `json:"castles"`
		QueenCaptures  []int `json:"queenCaptures"`
		ShortcutsTaken []int `json:"shortcutsTaken"`
		LandmarksHit   []int `json:"landmarksHit"`
		StickyEscapes  []int `json:"stickyEscapes"`
		HighScores     []int `json:"highScores"`
		Yachts         []int `json:"yachts"`
		UpperBonuses   []int `json:"upperBonuses"`
		BestTurnBank   []int `json:"bestTurnBank"`
		HotDiceCount   []int `json:"hotDiceCount"`
		Seats          []struct {
			Index int   `json:"index"`
			Books []int `json:"books"`
		} `json:"seats"`
	}
	sum.WinnerSeat = -1
	sum.WinnerTeam = -1
	if err := json.Unmarshal(ev.Summary, &sum); err != nil {
		return
	}

	topSet := make(map[int]bool)
	if len(sum.WinnerSeats) > 0 {
		for _, ws := range sum.WinnerSeats {
			topSet[ws] = true
		}
	} else if sum.WinnerSeat >= 0 {
		topSet[sum.WinnerSeat] = true
	} else if sum.WinnerTeam == 0 || sum.WinnerTeam == 1 {
		for _, s := range ev.Seats {
			if s.Index%2 == sum.WinnerTeam {
				topSet[s.Index] = true
			}
		}
	}
	isTie := sum.IsTie || (ev.GameID != "cribbage" && ev.GameID != "euchre" && ev.GameID != "spades" && len(sum.WinnerSeats) > 1)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	for _, s := range ev.Seats {
		if s.Kind != cards.SeatHuman || s.UserID == "" {
			continue
		}
		inTop := topSet[s.Index]
		won := !isTie && inTop
		tied := isTie && inTop
		highlights := make(map[string]int)
		switch ev.GameID {
		case "crazyeights":
			if won && sum.TargetScore > 0 {
				highlights["multiRoundWins"] = 1
			}
		case "gofish":
			for _, seat := range sum.Seats {
				if seat.Index == s.Index && len(seat.Books) > 0 {
					highlights["booksCompleted"] = len(seat.Books)
					break
				}
			}
		case "hearts":
			if s.Index >= 0 && s.Index < len(sum.MoonShots) && sum.MoonShots[s.Index] > 0 {
				highlights["moonShots"] = sum.MoonShots[s.Index]
			}
		case "euchre":
			team := s.Index % 2
			if team >= 0 && team < len(sum.Euchres) && sum.Euchres[team] > 0 {
				highlights["euchres"] = sum.Euchres[team]
			}
			if team >= 0 && team < len(sum.LoneMarches) && sum.LoneMarches[team] > 0 {
				highlights["loneMarches"] = sum.LoneMarches[team]
			}
		case "spades":
			if s.Index >= 0 && s.Index < len(sum.NilsMade) && sum.NilsMade[s.Index] > 0 {
				highlights["nilsMade"] = sum.NilsMade[s.Index]
			}
		case "ginrummy":
			if s.Index >= 0 && s.Index < len(sum.Gins) && sum.Gins[s.Index] > 0 {
				highlights["gins"] = sum.Gins[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.Undercuts) && sum.Undercuts[s.Index] > 0 {
				highlights["undercuts"] = sum.Undercuts[s.Index]
			}
		case "cribbage":
			lane := s.Index
			if len(ev.Seats) == 4 {
				lane = s.Index % 2
			}
			if lane >= 0 && lane < len(sum.Skunks) && sum.Skunks[lane] > 0 {
				highlights["skunks"] = sum.Skunks[lane]
			}
			if lane >= 0 && lane < len(sum.DoubleSkunk) && sum.DoubleSkunk[lane] > 0 {
				highlights["doubleSkunks"] = sum.DoubleSkunk[lane]
			}
		case "rummy500":
			if s.Index >= 0 && s.Index < len(sum.RummyBonus) && sum.RummyBonus[s.Index] > 0 {
				highlights["rummyBonuses"] = sum.RummyBonus[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.BigMelds) && sum.BigMelds[s.Index] > 0 {
				highlights["bigMelds"] = sum.BigMelds[s.Index]
			}
		case "connectfour":
			if won {
				highlights["fourInARowWins"] = 1
			}
		case "checkers":
			if s.Index >= 0 && s.Index < len(sum.KingsCrowned) && sum.KingsCrowned[s.Index] > 0 {
				highlights["kingsCrowned"] = sum.KingsCrowned[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.MultiJumps) && sum.MultiJumps[s.Index] > 0 {
				highlights["multiJumps"] = sum.MultiJumps[s.Index]
			}
		case "reversi":
			if s.Index >= 0 && s.Index < len(sum.CornersTaken) && sum.CornersTaken[s.Index] > 0 {
				highlights["cornersTaken"] = sum.CornersTaken[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.BigFlips) && sum.BigFlips[s.Index] > 0 {
				highlights["bigFlips"] = sum.BigFlips[s.Index]
			}
		case "mancala":
			if s.Index >= 0 && s.Index < len(sum.ExtraTurns) && sum.ExtraTurns[s.Index] > 0 {
				highlights["extraTurns"] = sum.ExtraTurns[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.Captures) && sum.Captures[s.Index] > 0 {
				highlights["captures"] = sum.Captures[s.Index]
			}
		case "backgammon":
			if s.Index >= 0 && s.Index < len(sum.Gammons) && sum.Gammons[s.Index] > 0 {
				highlights["gammons"] = sum.Gammons[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.Backgammons) && sum.Backgammons[s.Index] > 0 {
				highlights["backgammons"] = sum.Backgammons[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.BarHits) && sum.BarHits[s.Index] > 0 {
				highlights["barHits"] = sum.BarHits[s.Index]
			}
		case "chess":
			if s.Index >= 0 && s.Index < len(sum.Checkmates) && sum.Checkmates[s.Index] > 0 && won {
				highlights["checkmates"] = 1
			}
			if s.Index >= 0 && s.Index < len(sum.Promotions) && sum.Promotions[s.Index] > 0 {
				highlights["promotions"] = sum.Promotions[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.Castles) && sum.Castles[s.Index] > 0 {
				highlights["castles"] = 1
			}
			if s.Index >= 0 && s.Index < len(sum.QueenCaptures) && sum.QueenCaptures[s.Index] > 0 {
				highlights["queenCaptures"] = sum.QueenCaptures[s.Index]
			}
		case "wondertrail":
			if s.Index >= 0 && s.Index < len(sum.ShortcutsTaken) && sum.ShortcutsTaken[s.Index] > 0 {
				highlights["shortcutsTaken"] = sum.ShortcutsTaken[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.LandmarksHit) && sum.LandmarksHit[s.Index] > 0 {
				highlights["landmarksHit"] = sum.LandmarksHit[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.StickyEscapes) && sum.StickyEscapes[s.Index] > 0 {
				highlights["stickyEscapes"] = sum.StickyEscapes[s.Index]
			}
		case "yacht":
			if s.Index >= 0 && s.Index < len(sum.HighScores) && sum.HighScores[s.Index] > 0 {
				highlights["highScore"] = sum.HighScores[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.Yachts) && sum.Yachts[s.Index] > 0 {
				highlights["yachts"] = sum.Yachts[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.UpperBonuses) && sum.UpperBonuses[s.Index] > 0 {
				highlights["upperBonuses"] = sum.UpperBonuses[s.Index]
			}
		case "farkle":
			if s.Index >= 0 && s.Index < len(sum.BestTurnBank) && sum.BestTurnBank[s.Index] > 0 {
				highlights["bestTurnBank"] = sum.BestTurnBank[s.Index]
			}
			if s.Index >= 0 && s.Index < len(sum.HotDiceCount) && sum.HotDiceCount[s.Index] > 0 {
				highlights["hotDice"] = sum.HotDiceCount[s.Index]
			}
		}
		matchID := ev.MatchID + ":" + s.UserID
		if _, err := store.RecordMatch(ctx, cardstats.RecordInput{
			MatchID:    matchID,
			UserID:     s.UserID,
			GameID:     ev.GameID,
			Won:        won,
			Tied:       tied,
			Highlights: highlights,
		}); err != nil {
			logger.Warn("auto-record online card match failed", slog.String("match_id", matchID), slog.String("error", err.Error()))
		}
	}
}
