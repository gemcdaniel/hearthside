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

// FreeCellRecordInput describes a completed FreeCell run (Free Play or Daily Deal).
type FreeCellRecordInput struct {
	MatchID       string
	UserID        string
	DailyDate     string
	DealSeed      string
	Won           bool
	Moves         int
	ElapsedMs     int64
	AutoCompleted bool
}

// FreeCellUserStats holds lifetime personal-best FreeCell metrics for one user.
type FreeCellUserStats struct {
	UserID          string `json:"userId"`
	GamesPlayed     int    `json:"gamesPlayed"`
	Wins            int    `json:"wins"`
	BestTimeMs      *int64 `json:"bestTimeMs,omitempty"`
	FewestMoves     *int   `json:"fewestMoves,omitempty"`
	DailyStreak     int    `json:"dailyStreak"`
	BestDailyStreak int    `json:"bestDailyStreak"`
	LastDailyDate   string `json:"lastDailyDate,omitempty"`
	DailySolved     bool   `json:"dailySolved"`
	UpdatedAt       string `json:"updatedAt,omitempty"`
}

// FreeCellRecordResult reports whether a FreeCell run was recorded or deduplicated.
type FreeCellRecordResult struct {
	Recorded  bool              `json:"recorded"`
	Duplicate bool              `json:"duplicate"`
	Stats     FreeCellUserStats `json:"stats"`
}

// FreeCellDailyEntry represents one player's best entry on a Daily FreeCell leaderboard.
type FreeCellDailyEntry struct {
	UserID      string `json:"userId"`
	DisplayName string `json:"displayName"`
	AvatarID    string `json:"avatarId,omitempty"`
	AvatarURL   string `json:"avatarUrl,omitempty"`
	AccentColor string `json:"accentColor,omitempty"`
	DailyDate   string `json:"dailyDate"`
	DealSeed    string `json:"dealSeed,omitempty"`
	Moves       int    `json:"moves"`
	ElapsedMs   int64  `json:"elapsedMs"`
	CompletedAt string `json:"completedAt"`
}

// RecordFreeCellResult atomically records a FreeCell run across card_game_stats,
// freecell_stats, and (for Daily wins) freecell_daily_entries.
func (s *Store) RecordFreeCellResult(ctx context.Context, in FreeCellRecordInput) (FreeCellRecordResult, error) {
	if s == nil || s.db == nil {
		return FreeCellRecordResult{}, errors.New("cardstats store unavailable")
	}
	matchID := strings.TrimSpace(in.MatchID)
	userID := strings.TrimSpace(in.UserID)
	dailyDate := strings.TrimSpace(in.DailyDate)
	dealSeed := strings.TrimSpace(in.DealSeed)
	if len(dealSeed) > 64 {
		dealSeed = dealSeed[:64]
	}

	if matchID == "" || len(matchID) > maxMatchIDLen {
		return FreeCellRecordResult{}, fmt.Errorf("%w: invalid matchId", ErrInvalidInput)
	}
	for _, r := range matchID {
		if unicode.IsControl(r) {
			return FreeCellRecordResult{}, fmt.Errorf("%w: matchId must not contain control characters", ErrInvalidInput)
		}
	}
	if userID == "" {
		return FreeCellRecordResult{}, fmt.Errorf("%w: missing userId", ErrInvalidInput)
	}
	if in.ElapsedMs < 0 || in.ElapsedMs > 86_400_000 {
		return FreeCellRecordResult{}, fmt.Errorf("%w: elapsedMs out of range", ErrInvalidInput)
	}
	if in.Moves < 0 || in.Moves > 5000 || (in.Won && in.Moves == 0) {
		return FreeCellRecordResult{}, fmt.Errorf("%w: moves out of range", ErrInvalidInput)
	}
	if dailyDate != "" {
		if err := ValidateDailyDate(dailyDate); err != nil {
			return FreeCellRecordResult{}, err
		}
		parsedDate, _ := time.Parse("2006-01-02", dailyDate)
		earliest := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
		latest := s.now().UTC().Truncate(24 * time.Hour).Add(24 * time.Hour)
		if parsedDate.Before(earliest) || parsedDate.After(latest) {
			return FreeCellRecordResult{}, fmt.Errorf("%w: dailyDate %q out of allowed range", ErrInvalidInput, dailyDate)
		}
	}

	nowStr := s.now().UTC().Format(time.RFC3339Nano)
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return FreeCellRecordResult{}, fmt.Errorf("begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	dedupKey := userID + ":" + matchID
	res, err := tx.ExecContext(ctx, `
		INSERT OR IGNORE INTO card_match_dedup (match_id, user_id, game_id, recorded_at)
		VALUES (?, ?, 'freecell', ?)
	`, dedupKey, userID, nowStr)
	if err != nil {
		return FreeCellRecordResult{}, fmt.Errorf("insert freecell dedup: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return FreeCellRecordResult{}, fmt.Errorf("dedup rows affected: %w", err)
	}
	if affected == 0 {
		stats, err := s.getFreeCellStatsTx(ctx, tx, userID, dailyDate)
		if err != nil {
			return FreeCellRecordResult{}, err
		}
		return FreeCellRecordResult{Recorded: false, Duplicate: true, Stats: stats}, nil
	}

	var cPlayed, cWon, cTied int
	var hlRaw string
	err = tx.QueryRowContext(ctx, `
		SELECT games_played, games_won, games_tied, highlights_json
		FROM card_game_stats WHERE user_id = ? AND game_id = 'freecell'
	`, userID).Scan(&cPlayed, &cWon, &cTied, &hlRaw)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return FreeCellRecordResult{}, fmt.Errorf("read card_game_stats: %w", err)
	}
	highlights := decodeHighlights(hlRaw)
	cPlayed++
	if in.Won {
		cWon++
		if dailyDate != "" {
			highlights["dailyWins"]++
		}
		if in.AutoCompleted {
			highlights["autoCompletes"]++
		}
	}
	hlBytes, err := json.Marshal(highlights)
	if err != nil {
		return FreeCellRecordResult{}, fmt.Errorf("marshal highlights: %w", err)
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO card_game_stats (user_id, game_id, games_played, games_won, games_tied, highlights_json, updated_at)
		VALUES (?, 'freecell', ?, ?, ?, ?, ?)
		ON CONFLICT(user_id, game_id) DO UPDATE SET
			games_played = excluded.games_played,
			games_won = excluded.games_won,
			highlights_json = excluded.highlights_json,
			updated_at = excluded.updated_at
	`, userID, cPlayed, cWon, cTied, string(hlBytes), nowStr); err != nil {
		return FreeCellRecordResult{}, fmt.Errorf("upsert card_game_stats: %w", err)
	}

	var fPlayed, fWins, fStreak, fBestStreak int
	var bestTime, fewestMoves sql.NullInt64
	var lastDaily string
	err = tx.QueryRowContext(ctx, `
		SELECT games_played, wins, best_time_ms, fewest_moves, daily_streak, best_daily_streak, last_daily_date
		FROM freecell_stats WHERE user_id = ?
	`, userID).Scan(&fPlayed, &fWins, &bestTime, &fewestMoves, &fStreak, &fBestStreak, &lastDaily)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return FreeCellRecordResult{}, fmt.Errorf("read freecell_stats: %w", err)
	}
	fPlayed++
	if in.Won {
		fWins++
		if !bestTime.Valid || in.ElapsedMs < bestTime.Int64 {
			bestTime = sql.NullInt64{Int64: in.ElapsedMs, Valid: true}
		}
		if !fewestMoves.Valid || int64(in.Moves) < fewestMoves.Int64 {
			fewestMoves = sql.NullInt64{Int64: int64(in.Moves), Valid: true}
		}
		if dailyDate != "" && dailyDate > lastDaily {
			if isConsecutiveDay(lastDaily, dailyDate) {
				fStreak++
			} else {
				fStreak = 1
			}
			if fStreak > fBestStreak {
				fBestStreak = fStreak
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
		INSERT INTO freecell_stats (user_id, games_played, wins, best_time_ms, fewest_moves, daily_streak, best_daily_streak, last_daily_date, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(user_id) DO UPDATE SET
			games_played = excluded.games_played,
			wins = excluded.wins,
			best_time_ms = excluded.best_time_ms,
			fewest_moves = excluded.fewest_moves,
			daily_streak = excluded.daily_streak,
			best_daily_streak = excluded.best_daily_streak,
			last_daily_date = excluded.last_daily_date,
			updated_at = excluded.updated_at
	`, userID, fPlayed, fWins, bestTimeArg, fewestArg, fStreak, fBestStreak, lastDaily, nowStr); err != nil {
		return FreeCellRecordResult{}, fmt.Errorf("upsert freecell_stats: %w", err)
	}

	if in.Won && dailyDate != "" {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO freecell_daily_entries (daily_date, user_id, deal_seed, moves, elapsed_ms, completed_at)
			VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT(daily_date, user_id) DO UPDATE SET
				deal_seed = excluded.deal_seed,
				moves = excluded.moves,
				elapsed_ms = excluded.elapsed_ms,
				completed_at = excluded.completed_at
			WHERE excluded.elapsed_ms < freecell_daily_entries.elapsed_ms
			   OR (excluded.elapsed_ms = freecell_daily_entries.elapsed_ms AND excluded.moves < freecell_daily_entries.moves)
		`, dailyDate, userID, dealSeed, in.Moves, in.ElapsedMs, nowStr); err != nil {
			return FreeCellRecordResult{}, fmt.Errorf("upsert freecell_daily_entries: %w", err)
		}
	}

	stats, err := s.getFreeCellStatsTx(ctx, tx, userID, dailyDate)
	if err != nil {
		return FreeCellRecordResult{}, err
	}
	if err := tx.Commit(); err != nil {
		return FreeCellRecordResult{}, fmt.Errorf("commit tx: %w", err)
	}
	return FreeCellRecordResult{Recorded: true, Duplicate: false, Stats: stats}, nil
}

func (s *Store) getFreeCellStatsTx(ctx context.Context, tx *sql.Tx, userID, dailyDate string) (FreeCellUserStats, error) {
	out := FreeCellUserStats{UserID: userID}
	var bestTime, fewest sql.NullInt64
	err := tx.QueryRowContext(ctx, `
		SELECT games_played, wins, best_time_ms, fewest_moves, daily_streak, best_daily_streak, last_daily_date, updated_at
		FROM freecell_stats WHERE user_id = ?
	`, userID).Scan(&out.GamesPlayed, &out.Wins, &bestTime, &fewest, &out.DailyStreak, &out.BestDailyStreak, &out.LastDailyDate, &out.UpdatedAt)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return FreeCellUserStats{}, fmt.Errorf("query freecell_stats: %w", err)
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
			SELECT 1 FROM freecell_daily_entries WHERE daily_date = ? AND user_id = ?
		`, dailyDate, userID).Scan(&exists)
		out.DailySolved = exists == 1
	}
	return out, nil
}

// GetFreeCellStats returns a user's lifetime FreeCell personal bests and daily status.
func (s *Store) GetFreeCellStats(ctx context.Context, userID, todayDate string) (FreeCellUserStats, error) {
	if s == nil || s.db == nil {
		return FreeCellUserStats{}, errors.New("cardstats store unavailable")
	}
	if todayDate != "" {
		if err := ValidateDailyDate(todayDate); err != nil {
			return FreeCellUserStats{}, err
		}
	}
	out := FreeCellUserStats{UserID: userID}
	var bestTime, fewest sql.NullInt64
	err := s.db.QueryRowContext(ctx, `
		SELECT games_played, wins, best_time_ms, fewest_moves, daily_streak, best_daily_streak, last_daily_date, updated_at
		FROM freecell_stats WHERE user_id = ?
	`, userID).Scan(&out.GamesPlayed, &out.Wins, &bestTime, &fewest, &out.DailyStreak, &out.BestDailyStreak, &out.LastDailyDate, &out.UpdatedAt)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return FreeCellUserStats{}, fmt.Errorf("query freecell_stats: %w", err)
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
			SELECT 1 FROM freecell_daily_entries WHERE daily_date = ? AND user_id = ?
		`, todayDate, userID).Scan(&exists)
		out.DailySolved = exists == 1
	}
	return out, nil
}

// GetFreeCellDailyLeaderboard returns approved family entries for a Daily FreeCell Deal date.
func (s *Store) GetFreeCellDailyLeaderboard(ctx context.Context, dailyDate string) ([]FreeCellDailyEntry, error) {
	if s == nil || s.db == nil {
		return nil, errors.New("cardstats store unavailable")
	}
	if err := ValidateDailyDate(dailyDate); err != nil {
		return nil, err
	}
	rows, err := s.db.QueryContext(ctx, `
		SELECT u.id, u.nickname, u.preset_avatar_id, u.google_avatar_url, u.avatar_source, u.accent,
		       e.daily_date, e.deal_seed, e.moves, e.elapsed_ms, e.completed_at
		FROM freecell_daily_entries e
		JOIN users u ON u.id = e.user_id
		WHERE u.status = 'approved' AND e.daily_date = ?
		ORDER BY e.elapsed_ms ASC, e.moves ASC, e.completed_at ASC
	`, dailyDate)
	if err != nil {
		return nil, fmt.Errorf("query freecell daily leaderboard: %w", err)
	}
	defer func() { _ = rows.Close() }()

	out := make([]FreeCellDailyEntry, 0)
	for rows.Next() {
		var e FreeCellDailyEntry
		var googleAvatar, avatarSource string
		if err := rows.Scan(
			&e.UserID, &e.DisplayName, &e.AvatarID, &googleAvatar, &avatarSource, &e.AccentColor,
			&e.DailyDate, &e.DealSeed, &e.Moves, &e.ElapsedMs, &e.CompletedAt,
		); err != nil {
			return nil, fmt.Errorf("scan freecell daily entry: %w", err)
		}
		if avatarSource == "google" && googleAvatar != "" {
			e.AvatarURL = "/api/v1/users/" + e.UserID + "/avatar"
		}
		out = append(out, e)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate freecell daily leaderboard: %w", err)
	}
	return out, nil
}
