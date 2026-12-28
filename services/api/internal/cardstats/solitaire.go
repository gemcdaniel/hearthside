package cardstats

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode"
)

// SolitaireRecordInput describes a completed Solitaire run (Free Play or Daily Deal).
type SolitaireRecordInput struct {
	MatchID      string
	UserID       string
	DailyDate    string
	DrawCount    int
	ScoringMode  string
	Won          bool
	Score        int
	Moves        int
	ElapsedMs    int64
	AutoComplete bool
}

// SolitaireUserStats holds lifetime personal-best Solitaire metrics for one user.
type SolitaireUserStats struct {
	UserID          string `json:"userId"`
	GamesPlayed     int    `json:"gamesPlayed"`
	Wins            int    `json:"wins"`
	BestTimeMs      *int64 `json:"bestTimeMs,omitempty"`
	FewestMoves     *int   `json:"fewestMoves,omitempty"`
	HighScore       int    `json:"highScore"`
	DailyStreak     int    `json:"dailyStreak"`
	BestDailyStreak int    `json:"bestDailyStreak"`
	LastDailyDate   string `json:"lastDailyDate,omitempty"`
	DailySolved     bool   `json:"dailySolved"`
	UpdatedAt       string `json:"updatedAt,omitempty"`
}

// SolitaireRecordResult reports whether a Solitaire run was recorded or deduplicated.
type SolitaireRecordResult struct {
	Recorded  bool               `json:"recorded"`
	Duplicate bool               `json:"duplicate"`
	Stats     SolitaireUserStats `json:"stats"`
}

// SolitaireDailyEntry represents one player's best entry on a Daily Solitaire Deal leaderboard.
type SolitaireDailyEntry struct {
	UserID      string `json:"userId"`
	DisplayName string `json:"displayName"`
	AvatarID    string `json:"avatarId,omitempty"`
	AvatarURL   string `json:"avatarUrl,omitempty"`
	AccentColor string `json:"accentColor,omitempty"`
	DailyDate   string `json:"dailyDate"`
	DrawCount   int    `json:"drawCount"`
	ScoringMode string `json:"scoringMode"`
	Score       int    `json:"score"`
	Moves       int    `json:"moves"`
	ElapsedMs   int64  `json:"elapsedMs"`
	CompletedAt string `json:"completedAt"`
}

// ValidateDailyDate validates YYYY-MM-DD strings.
func ValidateDailyDate(raw string) error {
	if len(raw) != 10 {
		return fmt.Errorf("%w: invalid dailyDate %q", ErrInvalidInput, raw)
	}
	if _, err := time.Parse("2006-01-02", raw); err != nil {
		return fmt.Errorf("%w: invalid dailyDate %q", ErrInvalidInput, raw)
	}
	return nil
}

// RecordSolitaireResult atomically records a Solitaire run across card_game_stats,
// solitaire_stats, and (for Daily wins) solitaire_daily_entries.
func (s *Store) RecordSolitaireResult(ctx context.Context, in SolitaireRecordInput) (SolitaireRecordResult, error) {
	if s == nil || s.db == nil {
		return SolitaireRecordResult{}, errors.New("cardstats store unavailable")
	}
	matchID := strings.TrimSpace(in.MatchID)
	userID := strings.TrimSpace(in.UserID)
	dailyDate := strings.TrimSpace(in.DailyDate)
	scoringMode := strings.ToLower(strings.TrimSpace(in.ScoringMode))
	if scoringMode == "" {
		scoringMode = "standard"
	}

	if matchID == "" || len(matchID) > maxMatchIDLen {
		return SolitaireRecordResult{}, fmt.Errorf("%w: invalid matchId", ErrInvalidInput)
	}
	for _, r := range matchID {
		if unicode.IsControl(r) {
			return SolitaireRecordResult{}, fmt.Errorf("%w: matchId must not contain control characters", ErrInvalidInput)
		}
	}
	if userID == "" {
		return SolitaireRecordResult{}, fmt.Errorf("%w: missing userId", ErrInvalidInput)
	}
	if in.DrawCount != 1 && in.DrawCount != 3 {
		return SolitaireRecordResult{}, fmt.Errorf("%w: drawCount must be 1 or 3", ErrInvalidInput)
	}
	if scoringMode != "standard" && scoringMode != "vegas" {
		return SolitaireRecordResult{}, fmt.Errorf("%w: scoringMode must be standard or vegas", ErrInvalidInput)
	}
	if in.ElapsedMs < 0 || in.ElapsedMs > 86_400_000 {
		return SolitaireRecordResult{}, fmt.Errorf("%w: elapsedMs out of range", ErrInvalidInput)
	}
	if in.Moves < 0 || in.Moves > 5000 || (in.Won && in.Moves == 0) {
		return SolitaireRecordResult{}, fmt.Errorf("%w: moves out of range", ErrInvalidInput)
	}
	if in.Score < -500 || in.Score > 10000 {
		return SolitaireRecordResult{}, fmt.Errorf("%w: score out of range", ErrInvalidInput)
	}
	if dailyDate != "" {
		if err := ValidateDailyDate(dailyDate); err != nil {
			return SolitaireRecordResult{}, err
		}
		parsedDate, _ := time.Parse("2006-01-02", dailyDate)
		earliest := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
		latest := s.now().UTC().Truncate(24 * time.Hour).Add(24 * time.Hour)
		if parsedDate.Before(earliest) || parsedDate.After(latest) {
			return SolitaireRecordResult{}, fmt.Errorf("%w: dailyDate %q out of allowed range", ErrInvalidInput, dailyDate)
		}
	}

	nowStr := s.now().UTC().Format(time.RFC3339Nano)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return SolitaireRecordResult{}, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	// Scope deduplication key per user so players finishing the same Daily Deal never collide.
	dedupKey := userID + ":" + matchID
	res, err := tx.ExecContext(ctx, `
		INSERT OR IGNORE INTO card_match_dedup (match_id, user_id, game_id, recorded_at)
		VALUES (?, ?, 'solitaire', ?)
	`, dedupKey, userID, nowStr)
	if err != nil {
		return SolitaireRecordResult{}, fmt.Errorf("insert solitaire dedup: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return SolitaireRecordResult{}, fmt.Errorf("dedup rows affected: %w", err)
	}
	if affected == 0 {
		stats, err := s.getSolitaireStatsTx(ctx, tx, userID, dailyDate)
		if err != nil {
			return SolitaireRecordResult{}, err
		}
		return SolitaireRecordResult{Recorded: false, Duplicate: true, Stats: stats}, nil
	}

	// Update unified card_game_stats row.
	var cPlayed, cWon, cTied int
	var hlRaw string
	err = tx.QueryRowContext(ctx, `
		SELECT games_played, games_won, games_tied, highlights_json
		FROM card_game_stats WHERE user_id = ? AND game_id = 'solitaire'
	`, userID).Scan(&cPlayed, &cWon, &cTied, &hlRaw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return SolitaireRecordResult{}, fmt.Errorf("read card_game_stats: %w", err)
	}
	highlights := decodeHighlights(hlRaw)
	cPlayed++
	if in.Won {
		cWon++
		if dailyDate != "" {
			highlights["dailyWins"]++
		}
		if scoringMode == "vegas" {
			highlights["vegasWins"]++
		}
		if in.AutoComplete {
			highlights["autoCompletes"]++
		}
	}
	hlBytes, err := json.Marshal(highlights)
	if err != nil {
		return SolitaireRecordResult{}, fmt.Errorf("marshal highlights: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO card_game_stats (user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at)
		VALUES (?, 'solitaire', ?, ?, ?, ?, ?)
		ON CONFLICT(user_id, game_id) DO UPDATE SET
			games_played = excluded.games_played,
			games_won = excluded.games_won,
			highlights_json = excluded.highlights_json,
			updated_at = excluded.updated_at
	`, userID, cPlayed, cWon, cTied, string(hlBytes), nowStr); err != nil {
		return SolitaireRecordResult{}, fmt.Errorf("upsert card_game_stats: %w", err)
	}

	// Update solitaire_stats row.
	var sPlayed, sWins, sHigh, sStreak, sBestStreak int
	var bestTime sql.NullInt64
	var fewestMoves sql.NullInt64
	var lastDaily string
	err = tx.QueryRowContext(ctx, `
		SELECT games_played, wins, best_time_ms, fewest_moves, high_score, daily_streak, best_daily_streak, last_daily_date
		FROM solitaire_stats WHERE user_id = ?
	`, userID).Scan(&sPlayed, &sWins, &bestTime, &fewestMoves, &sHigh, &sStreak, &sBestStreak, &lastDaily)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return SolitaireRecordResult{}, fmt.Errorf("read solitaire_stats: %w", err)
	}
	sPlayed++
	if in.Won {
		sWins++
		if !bestTime.Valid || in.ElapsedMs < bestTime.Int64 {
			bestTime = sql.NullInt64{Int64: in.ElapsedMs, Valid: true}
		}
		if !fewestMoves.Valid || int64(in.Moves) < fewestMoves.Int64 {
			fewestMoves = sql.NullInt64{Int64: int64(in.Moves), Valid: true}
		}
		if in.Score > sHigh {
			sHigh = in.Score
		}
		if dailyDate != "" && dailyDate > lastDaily {
			if isConsecutiveDay(lastDaily, dailyDate) {
				sStreak++
			} else {
				sStreak = 1
			}
			if sStreak > sBestStreak {
				sBestStreak = sStreak
			}
			lastDaily = dailyDate
		}
	}

	var bestTimeArg any
	if bestTime.Valid {
		bestTimeArg = bestTime.Int64
	}
	var fewestArg any
	if fewestMoves.Valid {
		fewestArg = fewestMoves.Int64
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO solitaire_stats (user_id, games_played, wins, best_time_ms, fewest_moves, high_score, daily_streak, best_daily_streak, last_daily_date, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id) DO UPDATE SET
			games_played = excluded.games_played,
			wins = excluded.wins,
			best_time_ms = excluded.best_time_ms,
			fewest_moves = excluded.fewest_moves,
			high_score = excluded.high_score,
			daily_streak = excluded.daily_streak,
			best_daily_streak = excluded.best_daily_streak,
			last_daily_date = excluded.last_daily_date,
			updated_at = excluded.updated_at
	`, userID, sPlayed, sWins, bestTimeArg, fewestArg, sHigh, sStreak, sBestStreak, lastDaily, nowStr); err != nil {
		return SolitaireRecordResult{}, fmt.Errorf("upsert solitaire_stats: %w", err)
	}

	// Upsert Daily Solitaire entry keeping the best run (score DESC, elapsed_ms ASC, moves ASC).
	if in.Won && dailyDate != "" {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO solitaire_daily_entries (daily_date, user_id, draw_count, scoring_mode, score, moves, elapsed_ms, completed_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(daily_date, user_id) DO UPDATE SET
				draw_count = excluded.draw_count,
				scoring_mode = excluded.scoring_mode,
				score = excluded.score,
				moves = excluded.moves,
				elapsed_ms = excluded.elapsed_ms,
				completed_at = excluded.completed_at
			WHERE excluded.score > solitaire_daily_entries.score
			   OR (excluded.score = solitaire_daily_entries.score AND excluded.elapsed_ms < solitaire_daily_entries.elapsed_ms)
			   OR (excluded.score = solitaire_daily_entries.score AND excluded.elapsed_ms = solitaire_daily_entries.elapsed_ms AND excluded.moves < solitaire_daily_entries.moves)
		`, dailyDate, userID, in.DrawCount, scoringMode, in.Score, in.Moves, in.ElapsedMs, nowStr); err != nil {
			return SolitaireRecordResult{}, fmt.Errorf("upsert solitaire_daily_entries: %w", err)
		}
	}

	stats, err := s.getSolitaireStatsTx(ctx, tx, userID, dailyDate)
	if err != nil {
		return SolitaireRecordResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return SolitaireRecordResult{}, fmt.Errorf("commit tx: %w", err)
	}
	return SolitaireRecordResult{Recorded: true, Duplicate: false, Stats: stats}, nil
}

func (s *Store) getSolitaireStatsTx(ctx context.Context, tx *sql.Tx, userID, dailyDate string) (SolitaireUserStats, error) {
	out := SolitaireUserStats{UserID: userID}
	var bestTime, fewest sql.NullInt64
	err := tx.QueryRowContext(ctx, `
		SELECT games_played, wins, best_time_ms, fewest_moves, high_score, daily_streak, best_daily_streak, last_daily_date, updated_at
		FROM solitaire_stats WHERE user_id = ?
	`, userID).Scan(&out.GamesPlayed, &out.Wins, &bestTime, &fewest, &out.HighScore, &out.DailyStreak, &out.BestDailyStreak, &out.LastDailyDate, &out.UpdatedAt)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return SolitaireUserStats{}, fmt.Errorf("query solitaire_stats: %w", err)
	}
	if bestTime.Valid {
		v := bestTime.Int64
		out.BestTimeMs = &v
	}
	if fewest.Valid {
		v := int(fewest.Int64)
		out.FewestMoves = &v
	}
	if dailyDate != "" {
		var exists int
		_ = tx.QueryRowContext(ctx, `
			SELECT 1 FROM solitaire_daily_entries WHERE daily_date = ? AND user_id = ?
		`, dailyDate, userID).Scan(&exists)
		out.DailySolved = exists == 1
	}
	return out, nil
}

// GetSolitaireStats returns a user's lifetime Solitaire personal bests and daily status.
func (s *Store) GetSolitaireStats(ctx context.Context, userID, todayDate string) (SolitaireUserStats, error) {
	if s == nil || s.db == nil {
		return SolitaireUserStats{}, errors.New("cardstats store unavailable")
	}
	if todayDate != "" {
		if err := ValidateDailyDate(todayDate); err != nil {
			return SolitaireUserStats{}, err
		}
	}
	out := SolitaireUserStats{UserID: userID}
	var bestTime, fewest sql.NullInt64
	err := s.db.QueryRowContext(ctx, `
		SELECT games_played, wins, best_time_ms, fewest_moves, high_score, daily_streak, best_daily_streak, last_daily_date, updated_at
		FROM solitaire_stats WHERE user_id = ?
	`, userID).Scan(&out.GamesPlayed, &out.Wins, &bestTime, &fewest, &out.HighScore, &out.DailyStreak, &out.BestDailyStreak, &out.LastDailyDate, &out.UpdatedAt)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return SolitaireUserStats{}, fmt.Errorf("query solitaire_stats: %w", err)
	}
	if bestTime.Valid {
		v := bestTime.Int64
		out.BestTimeMs = &v
	}
	if fewest.Valid {
		v := int(fewest.Int64)
		out.FewestMoves = &v
	}
	if todayDate != "" {
		var exists int
		_ = s.db.QueryRowContext(ctx, `
			SELECT 1 FROM solitaire_daily_entries WHERE daily_date = ? AND user_id = ?
		`, todayDate, userID).Scan(&exists)
		out.DailySolved = exists == 1
	}
	return out, nil
}

// GetSolitaireDailyLeaderboard returns approved family entries for a Daily Solitaire Deal date.
func (s *Store) GetSolitaireDailyLeaderboard(ctx context.Context, dailyDate string) ([]SolitaireDailyEntry, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("cardstats store unavailable")
	}
	if err := ValidateDailyDate(dailyDate); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT u.id, u.nickname, u.preset_avatar_id, u.google_avatar_url, u.avatar_source, u.accent,
		       e.daily_date, e.draw_count, e.scoring_mode, e.score, e.moves, e.elapsed_ms, e.completed_at
		FROM solitaire_daily_entries e
		JOIN users u ON u.id = e.user_id
		WHERE u.status = 'approved' AND e.daily_date = ?
		ORDER BY e.score DESC, e.elapsed_ms ASC, e.moves ASC, e.completed_at ASC
	`, dailyDate)
	if err != nil {
		return nil, fmt.Errorf("query solitaire daily leaderboard: %w", err)
	}
	defer func() { _ = rows.Close() }()

	out := make([]SolitaireDailyEntry, 0)
	for rows.Next() {
		var e SolitaireDailyEntry
		var googleAvatar, avatarSource string
		if err := rows.Scan(
			&e.UserID, &e.DisplayName, &e.AvatarID, &googleAvatar, &avatarSource, &e.AccentColor,
			&e.DailyDate, &e.DrawCount, &e.ScoringMode, &e.Score, &e.Moves, &e.ElapsedMs, &e.CompletedAt,
		); err != nil {
			return nil, fmt.Errorf("scan solitaire daily entry: %w", err)
		}
		if avatarSource == "google" && googleAvatar != "" {
			e.AvatarURL = "/api/v1/users/" + e.UserID + "/avatar"
		}
		out = append(out, e)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate solitaire daily leaderboard: %w", err)
	}
	return out, nil
}

func isConsecutiveDay(prevDate, currDate string) bool {
	if prevDate == "" {
		return false
	}
	prev, err1 := time.Parse("2006-01-02", prevDate)
	curr, err2 := time.Parse("2006-01-02", currDate)
	if err1 != nil || err2 != nil {
		return false
	}
	return curr.Sub(prev) == 24*time.Hour
}
