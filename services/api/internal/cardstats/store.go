// Package cardstats stores lifetime card-game statistics and serves unified
// Family Card Room standings across online and Solo vs. CPU matches (D76).
package cardstats

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode"
)

const (
	maxMatchIDLen = 128
)

var (
	// ErrInvalidInput indicates a malformed card stats payload or parameter.
	ErrInvalidInput = errors.New("invalid card stats input")
)

var validGames = map[string]bool{
	"crazyeights": true,
	"gofish":      true,
	"hearts":      true,
	"euchre":      true,
	"spades":      true,
	"ginrummy":    true,
	"cribbage":    true,
	"rummy500":    true,
	"solitaire":   true,
	"freecell":    true,
	"connectfour": true,
	"checkers":    true,
	"reversi":     true,
	"mancala":     true,
	"backgammon":  true,
	"chess":       true,
	"wondertrail": true,
	"dominoes":    true,
	"yacht":       true,
	"farkle":      true,
}

var gameHighlightLimits = map[string]map[string]int{
	"crazyeights": {"multiRoundWins": 1},
	"gofish":      {"booksCompleted": 13},
	"hearts":      {"moonShots": 20},
	"euchre":      {"euchres": 20, "loneMarches": 20},
	"spades":      {"nilsMade": 20},
	"ginrummy":    {"gins": 20, "undercuts": 20},
	"cribbage":    {"skunks": 5, "doubleSkunks": 5},
	"rummy500":    {"rummyBonuses": 20, "bigMelds": 50},
	"solitaire":   {"dailyWins": 1, "vegasWins": 1, "autoCompletes": 1},
	"freecell":    {"dailyWins": 1, "autoCompletes": 1},
	"connectfour": {"fourInARowWins": 1},
	"checkers":    {"kingsCrowned": 12, "multiJumps": 12},
	"reversi":     {"cornersTaken": 4, "bigFlips": 20},
	"mancala":     {"extraTurns": 50, "captures": 50},
	"backgammon":  {"gammons": 10, "backgammons": 10, "barHits": 50},
	"chess":       {"checkmates": 1, "promotions": 8, "castles": 1, "queenCaptures": 2},
	"wondertrail": {"shortcutsTaken": 20, "landmarksHit": 20, "stickyEscapes": 20},
	"dominoes":    {"allFivesScored": 200, "doublesPlayed": 50, "blockedWins": 20},
	"yacht":       {"highScore": 1575, "yachts": 13, "upperBonuses": 1},
	"farkle":      {"bestTurnBank": 25000, "hotDice": 50},
}

var maxHighlightKeys = map[string]bool{
	"highScore":    true,
	"bestTurnBank": true,
}

// ValidGameID reports whether gameID is one of the 6 Hearthside card games.
func ValidGameID(gameID string) bool {
	return validGames[strings.ToLower(strings.TrimSpace(gameID))]
}

// RecordInput describes a single completed card match result for one user.
type RecordInput struct {
	MatchID    string
	UserID     string
	GameID     string
	Won        bool
	Tied       bool
	Highlights map[string]int
}

// UserStats represents a user's lifetime stats for one game (or overall).
type UserStats struct {
	UserID      string         `json:"userId"`
	DisplayName string         `json:"displayName"`
	AvatarID    string         `json:"avatarId,omitempty"`
	AvatarURL   string         `json:"avatarUrl,omitempty"`
	AccentColor string         `json:"accentColor,omitempty"`
	GameID      string         `json:"gameId"`
	GamesPlayed int            `json:"gamesPlayed"`
	GamesWon    int            `json:"gamesWon"`
	GamesTied   int            `json:"gamesTied"`
	WinRate     float64        `json:"winRate"`
	Highlights  map[string]int `json:"highlights"`
	UpdatedAt   string         `json:"updatedAt,omitempty"`
}

// RecordResult reports whether the match was newly recorded or deduplicated.
type RecordResult struct {
	Recorded  bool      `json:"recorded"`
	Duplicate bool      `json:"duplicate"`
	Stats     UserStats `json:"stats"`
}

// Store persists card game statistics in SQLite.
type Store struct {
	db  *sql.DB
	now func() time.Time
}

// NewStore creates a new cardstats Store.
func NewStore(db *sql.DB, now func() time.Time) *Store {
	if now == nil {
		now = time.Now
	}
	return &Store{db: db, now: now}
}

// RecordMatch atomically deduplicates matchID and updates card_game_stats.
func (s *Store) RecordMatch(ctx context.Context, in RecordInput) (RecordResult, error) {
	if s == nil || s.db == nil {
		return RecordResult{}, errors.New("cardstats store unavailable")
	}
	matchID := strings.TrimSpace(in.MatchID)
	userID := strings.TrimSpace(in.UserID)
	gameID := strings.ToLower(strings.TrimSpace(in.GameID))
	if matchID == "" || len(matchID) > maxMatchIDLen {
		return RecordResult{}, fmt.Errorf("%w: invalid matchId", ErrInvalidInput)
	}
	for _, r := range matchID {
		if unicode.IsControl(r) {
			return RecordResult{}, fmt.Errorf("%w: matchId must not contain control characters", ErrInvalidInput)
		}
	}
	if userID == "" {
		return RecordResult{}, fmt.Errorf("%w: missing userId", ErrInvalidInput)
	}
	if !ValidGameID(gameID) {
		return RecordResult{}, fmt.Errorf("%w: unknown gameId %q", ErrInvalidInput, gameID)
	}

	if len(in.Highlights) > 16 {
		return RecordResult{}, fmt.Errorf("%w: too many highlight keys", ErrInvalidInput)
	}
	limits := gameHighlightLimits[gameID]
	sanitized := make(map[string]int, len(in.Highlights))
	for k, v := range in.Highlights {
		maxAllowed, ok := limits[k]
		if !ok {
			return RecordResult{}, fmt.Errorf("%w: highlight %q is not valid for %s", ErrInvalidInput, k, gameID)
		}
		if v < 0 || v > maxAllowed {
			return RecordResult{}, fmt.Errorf("%w: highlight %q value %d out of range (0..%d)", ErrInvalidInput, k, v, maxAllowed)
		}
		if v > 0 {
			sanitized[k] = v
		}
	}
	if in.Won && in.Tied {
		return RecordResult{}, fmt.Errorf("%w: match cannot be both won and tied", ErrInvalidInput)
	}
	if gameID == "crazyeights" && sanitized["multiRoundWins"] > 0 && !in.Won {
		return RecordResult{}, fmt.Errorf("%w: multiRoundWins requires won=true", ErrInvalidInput)
	}
	if (sanitized["fourInARowWins"] > 0 || sanitized["skunks"] > 0 || sanitized["doubleSkunks"] > 0 || sanitized["checkmates"] > 0) && !in.Won {
		return RecordResult{}, fmt.Errorf("%w: win-only highlight requires won=true", ErrInvalidInput)
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return RecordResult{}, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	nowStr := s.now().UTC().Format(time.RFC3339)

	// Scope deduplication key per user so one player cannot poison another player's matchId.
	dedupKey := userID + ":" + matchID
	res, err := tx.ExecContext(ctx,
		`INSERT OR IGNORE INTO card_match_dedup (match_id, user_id, game_id, recorded_at) VALUES (?, ?, ?, ?)`,
		dedupKey, userID, gameID, nowStr,
	)
	if err != nil {
		return RecordResult{}, fmt.Errorf("insert dedup: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return RecordResult{}, fmt.Errorf("rows affected: %w", err)
	}

	var played, won, tied int
	var hlRaw string
	var updatedAt string
	err = tx.QueryRowContext(ctx,
		`SELECT games_played, games_won, games_tied, highlights_json, updated_at FROM card_game_stats WHERE user_id = ? AND game_id = ?`,
		userID, gameID,
	).Scan(&played, &won, &tied, &hlRaw, &updatedAt)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return RecordResult{}, fmt.Errorf("read existing stats: %w", err)
	}

	highlights := decodeHighlights(hlRaw)
	if affected == 0 {
		if err := tx.Commit(); err != nil {
			return RecordResult{}, fmt.Errorf("commit duplicate tx: %w", err)
		}
		return RecordResult{
			Recorded:  false,
			Duplicate: true,
			Stats: UserStats{
				UserID:      userID,
				GameID:      gameID,
				GamesPlayed: played,
				GamesWon:    won,
				GamesTied:   tied,
				WinRate:     computeWinRate(won, played),
				Highlights:  highlights,
				UpdatedAt:   updatedAt,
			},
		}, nil
	}

	played++
	if in.Won {
		won++
	}
	if in.Tied {
		tied++
	}
	for k, v := range sanitized {
		if maxHighlightKeys[k] {
			if v > highlights[k] {
				highlights[k] = v
			}
		} else {
			highlights[k] += v
		}
	}
	hlBytes, err := json.Marshal(highlights)
	if err != nil {
		return RecordResult{}, fmt.Errorf("marshal highlights: %w", err)
	}

	_, err = tx.ExecContext(ctx, `
		INSERT INTO card_game_stats (user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id, game_id) DO UPDATE SET
			games_played = excluded.games_played,
			games_won = excluded.games_won,
			games_tied = excluded.games_tied,
			highlights_json = excluded.highlights_json,
			updated_at = excluded.updated_at
	`, userID, gameID, played, won, tied, string(hlBytes), nowStr)
	if err != nil {
		return RecordResult{}, fmt.Errorf("upsert stats: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return RecordResult{}, fmt.Errorf("commit tx: %w", err)
	}

	return RecordResult{
		Recorded:  true,
		Duplicate: false,
		Stats: UserStats{
			UserID:      userID,
			GameID:      gameID,
			GamesPlayed: played,
			GamesWon:    won,
			GamesTied:   tied,
			WinRate:     computeWinRate(won, played),
			Highlights:  highlights,
			UpdatedAt:   nowStr,
		},
	}, nil
}

// Leaderboard returns approved family standings for one card game or overall ("all" / "").
func (s *Store) Leaderboard(ctx context.Context, gameID string) ([]UserStats, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("cardstats store unavailable")
	}
	normalized := strings.ToLower(strings.TrimSpace(gameID))
	if normalized == "" {
		normalized = "all"
	}
	if normalized != "all" && normalized != "board" && normalized != "dice" && !ValidGameID(normalized) {
		return nil, fmt.Errorf("%w: unknown gameId %q", ErrInvalidInput, gameID)
	}

	var rows *sql.Rows
	var err error
	switch normalized {
	case "all":
		rows, err = s.db.QueryContext(ctx, `
			SELECT u.id, u.nickname, u.preset_avatar_id, u.google_avatar_url, u.avatar_source, u.accent,
			       s.games_played, s.games_won, s.games_tied, s.highlights_json, s.updated_at
			FROM card_game_stats s
			JOIN users u ON u.id = s.user_id
			WHERE u.status = 'approved'
			  AND s.game_id IN ('crazyeights', 'gofish', 'hearts', 'euchre', 'spades', 'ginrummy', 'cribbage', 'rummy500', 'solitaire', 'freecell')
		`)
	case "board":
		rows, err = s.db.QueryContext(ctx, `
			SELECT u.id, u.nickname, u.preset_avatar_id, u.google_avatar_url, u.avatar_source, u.accent,
			       s.games_played, s.games_won, s.games_tied, s.highlights_json, s.updated_at
			FROM card_game_stats s
			JOIN users u ON u.id = s.user_id
			WHERE u.status = 'approved'
			  AND s.game_id IN ('connectfour', 'checkers', 'reversi', 'mancala', 'backgammon', 'chess', 'wondertrail', 'dominoes')
		`)
	case "dice":
		rows, err = s.db.QueryContext(ctx, `
			SELECT u.id, u.nickname, u.preset_avatar_id, u.google_avatar_url, u.avatar_source, u.accent,
			       s.games_played, s.games_won, s.games_tied, s.highlights_json, s.updated_at
			FROM card_game_stats s
			JOIN users u ON u.id = s.user_id
			WHERE u.status = 'approved'
			  AND s.game_id IN ('yacht', 'farkle')
		`)
	default:
		rows, err = s.db.QueryContext(ctx, `
			SELECT u.id, u.nickname, u.preset_avatar_id, u.google_avatar_url, u.avatar_source, u.accent,
			       s.games_played, s.games_won, s.games_tied, s.highlights_json, s.updated_at
			FROM card_game_stats s
			JOIN users u ON u.id = s.user_id
			WHERE u.status = 'approved' AND s.game_id = ?
		`, normalized)
	}
	if err != nil {
		return nil, fmt.Errorf("query leaderboard: %w", err)
	}
	defer func() { _ = rows.Close() }()

	byUser := make(map[string]*UserStats)
	for rows.Next() {
		var uid, nickname, presetAvatar, googleAvatar, avatarSource, accent, hlRaw, updatedAt string
		var played, won, tied int
		if err := rows.Scan(&uid, &nickname, &presetAvatar, &googleAvatar, &avatarSource, &accent, &played, &won, &tied, &hlRaw, &updatedAt); err != nil {
			return nil, fmt.Errorf("scan leaderboard row: %w", err)
		}
		avatarURL := ""
		if avatarSource == "google" && googleAvatar != "" {
			avatarURL = "/api/v1/users/" + uid + "/avatar"
		}
		entry, ok := byUser[uid]
		if !ok {
			entry = &UserStats{
				UserID:      uid,
				DisplayName: nickname,
				AvatarID:    presetAvatar,
				AvatarURL:   avatarURL,
				AccentColor: accent,
				GameID:      normalized,
				Highlights:  make(map[string]int),
				UpdatedAt:   updatedAt,
			}
			byUser[uid] = entry
		}
		entry.GamesPlayed += played
		entry.GamesWon += won
		entry.GamesTied += tied
		if updatedAt > entry.UpdatedAt {
			entry.UpdatedAt = updatedAt
		}
		for k, v := range decodeHighlights(hlRaw) {
			if maxHighlightKeys[k] {
				if v > entry.Highlights[k] {
					entry.Highlights[k] = v
				}
			} else {
				entry.Highlights[k] += v
			}
		}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate leaderboard: %w", err)
	}

	out := make([]UserStats, 0, len(byUser))
	for _, entry := range byUser {
		entry.WinRate = computeWinRate(entry.GamesWon, entry.GamesPlayed)
		out = append(out, *entry)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].GamesWon != out[j].GamesWon {
			return out[i].GamesWon > out[j].GamesWon
		}
		if out[i].WinRate != out[j].WinRate {
			return out[i].WinRate > out[j].WinRate
		}
		if out[i].GamesTied != out[j].GamesTied {
			return out[i].GamesTied > out[j].GamesTied
		}
		if out[i].GamesPlayed != out[j].GamesPlayed {
			return out[i].GamesPlayed > out[j].GamesPlayed
		}
		return out[i].DisplayName < out[j].DisplayName
	})
	return out, nil
}

func decodeHighlights(raw string) map[string]int {
	out := make(map[string]int)
	if strings.TrimSpace(raw) == "" {
		return out
	}
	_ = json.Unmarshal([]byte(raw), &out)
	return out
}

func computeWinRate(won, played int) float64 {
	if played <= 0 {
		return 0
	}
	return float64(won) / float64(played)
}
