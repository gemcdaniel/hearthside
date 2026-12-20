package challenges

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/gemcdaniel/hearthside/engine/wordtiles"
	"github.com/gemcdaniel/hearthside/services/api/internal/auth"
)

const (
	canonicalTimestampLayout = "2006-01-02T15:04:05.000000Z"
	maxElapsedMs             = 86_400_000
)

type queryRower interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// Service manages family-wide Custom Family Word Challenges (D56, D64).
type Service struct {
	db  *sql.DB
	now func() time.Time
}

// NewService constructs a Service backed by database.
func NewService(database *sql.DB, nowFn func() time.Time) *Service {
	if nowFn == nil {
		nowFn = time.Now
	}
	return &Service{
		db:  database,
		now: nowFn,
	}
}

type userRecord struct {
	info    PlayerInfo
	role    string
	isChild bool
}

func formatAvatarURL(userID, avatarSource, googleAvatarURL string) string {
	if avatarSource == "google" && googleAvatarURL != "" {
		return "/api/v1/users/" + userID + "/avatar"
	}
	return ""
}

func lookupUser(ctx context.Context, q queryRower, userID string) (userRecord, error) {
	trimmedUID := strings.TrimSpace(userID)
	if trimmedUID == "" {
		return userRecord{}, ErrNotFound
	}

	var rec userRecord
	var status, googleAvatarURL string
	var isChildInt int
	err := q.QueryRowContext(ctx, `
		SELECT id, nickname, role, status, is_child, avatar_source, google_avatar_url, preset_avatar_id, accent
		FROM users
		WHERE id = ?
	`, trimmedUID).Scan(
		&rec.info.UserID,
		&rec.info.Nickname,
		&rec.role,
		&status,
		&isChildInt,
		&rec.info.AvatarSource,
		&googleAvatarURL,
		&rec.info.PresetAvatarID,
		&rec.info.Accent,
	)
	if errors.Is(err, sql.ErrNoRows) || status != "approved" {
		return userRecord{}, ErrNotFound
	}
	if err != nil {
		return userRecord{}, fmt.Errorf("query user: %w", err)
	}
	rec.isChild = isChildInt == 1
	rec.info.IsChild = rec.isChild
	rec.info.AvatarURL = formatAvatarURL(rec.info.UserID, rec.info.AvatarSource, googleAvatarURL)
	return rec, nil
}

func validateChallengeMode(raw string) (wordtiles.Mode, wordtiles.ModeConfig, error) {
	mode := wordtiles.Mode(strings.TrimSpace(raw))
	switch mode {
	case wordtiles.Mode4Letter, wordtiles.Mode5Letter, wordtiles.Mode6Letter:
		cfg, err := wordtiles.ConfigForMode(mode)
		if err != nil {
			return "", wordtiles.ModeConfig{}, fmt.Errorf("%w: %w", ErrInvalidInput, err)
		}
		return mode, cfg, nil
	default:
		return "", wordtiles.ModeConfig{}, fmt.Errorf("%w: mode must be 4-letter, 5-letter, or 6-letter", ErrInvalidInput)
	}
}

func validateDictionaryWord(cfg wordtiles.ModeConfig, raw string) (string, error) {
	norm, ok := wordtiles.NormalizeWord(raw)
	if !ok || len(norm) != cfg.WordLength {
		return "", fmt.Errorf("%w: word must be %d letters (A-Z)", ErrInvalidWord, cfg.WordLength)
	}
	if !wordtiles.IsValidGuess(cfg.WordLength, norm) {
		return "", fmt.Errorf("%w: %q is not in the %s word list", ErrInvalidWord, norm, cfg.Mode)
	}
	return norm, nil
}

// CreateChallenge validates the secret word against the mode's dictionary and stores a family challenge.
func (s *Service) CreateChallenge(ctx context.Context, userID string, in CreateInput) (*ChallengeSummary, error) {
	if s.db == nil {
		return nil, fmt.Errorf("challenges database unavailable")
	}
	creator, err := lookupUser(ctx, s.db, userID)
	if err != nil {
		return nil, err
	}
	mode, cfg, err := validateChallengeMode(in.Mode)
	if err != nil {
		return nil, err
	}
	secretWord, err := validateDictionaryWord(cfg, in.SecretWord)
	if err != nil {
		return nil, err
	}

	id := auth.NewID()
	createdAt := s.now().UTC().Format(canonicalTimestampLayout)
	hardModeInt := 0
	if in.HardMode {
		hardModeInt = 1
	}

	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO family_word_challenges (
			id, creator_user_id, mode, secret_word, hard_mode, created_at
		) VALUES (?, ?, ?, ?, ?, ?)
	`, id, creator.info.UserID, string(mode), secretWord, hardModeInt, createdAt); err != nil {
		return nil, fmt.Errorf("insert family word challenge: %w", err)
	}

	return &ChallengeSummary{
		ID:         id,
		Creator:    creator.info,
		Mode:       string(mode),
		WordLength: cfg.WordLength,
		MaxGuesses: cfg.MaxGuesses,
		HardMode:   in.HardMode,
		CreatedAt:  createdAt,
		IsCreator:  true,
		CanArchive: true,
		MyStatus:   "not_started",
		Results:    []ResultRow{},
		SecretWord: secretWord,
	}, nil
}

// ListChallenges returns active family challenges newest-first, hiding secretWord from unfinished players.
func (s *Service) ListChallenges(ctx context.Context, userID string) ([]ChallengeSummary, error) {
	if s.db == nil {
		return nil, fmt.Errorf("challenges database unavailable")
	}
	caller, err := lookupUser(ctx, s.db, userID)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, `
		SELECT c.id, c.mode, c.secret_word, c.hard_mode, c.created_at,
		       u.id, u.nickname, u.avatar_source, u.google_avatar_url, u.preset_avatar_id, u.accent, u.is_child
		FROM family_word_challenges c
		JOIN users u ON u.id = c.creator_user_id
		WHERE c.archived_at IS NULL
		ORDER BY c.created_at DESC, c.id DESC
	`)
	if err != nil {
		return nil, fmt.Errorf("query family challenges: %w", err)
	}
	defer func() {
		_ = rows.Close()
	}()

	type rawChallenge struct {
		summary    ChallengeSummary
		secretWord string
	}
	list := make([]rawChallenge, 0)
	indexByID := make(map[string]int)

	for rows.Next() {
		var item rawChallenge
		var hardInt, creatorIsChildInt int
		var creatorGoogleAvatar string
		if err := rows.Scan(
			&item.summary.ID,
			&item.summary.Mode,
			&item.secretWord,
			&hardInt,
			&item.summary.CreatedAt,
			&item.summary.Creator.UserID,
			&item.summary.Creator.Nickname,
			&item.summary.Creator.AvatarSource,
			&creatorGoogleAvatar,
			&item.summary.Creator.PresetAvatarID,
			&item.summary.Creator.Accent,
			&creatorIsChildInt,
		); err != nil {
			return nil, fmt.Errorf("scan family challenge: %w", err)
		}
		cfg, cfgErr := wordtiles.ConfigForMode(wordtiles.Mode(item.summary.Mode))
		if cfgErr != nil {
			continue
		}
		item.summary.Creator.IsChild = creatorIsChildInt == 1
		item.summary.Creator.AvatarURL = formatAvatarURL(item.summary.Creator.UserID, item.summary.Creator.AvatarSource, creatorGoogleAvatar)
		item.summary.WordLength = cfg.WordLength
		item.summary.MaxGuesses = cfg.MaxGuesses
		item.summary.HardMode = hardInt == 1
		item.summary.IsCreator = item.summary.Creator.UserID == caller.info.UserID
		item.summary.CanArchive = item.summary.IsCreator || caller.role == "admin"
		item.summary.MyStatus = "not_started"
		item.summary.Results = []ResultRow{}

		indexByID[item.summary.ID] = len(list)
		list = append(list, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterate family challenges: %w", err)
	}

	if len(list) == 0 {
		return []ChallengeSummary{}, nil
	}

	attRows, err := s.db.QueryContext(ctx, `
		SELECT a.challenge_id, a.user_id, a.status, a.guesses_used, a.elapsed_ms,
		       COALESCE(a.completed_at, ''), u.nickname, u.avatar_source, u.google_avatar_url, u.preset_avatar_id, u.accent, u.is_child
		FROM family_word_challenge_attempts a
		JOIN family_word_challenges c ON c.id = a.challenge_id
		JOIN users u ON u.id = a.user_id
		WHERE c.archived_at IS NULL
	`)
	if err != nil {
		return nil, fmt.Errorf("query family challenge attempts: %w", err)
	}
	defer func() {
		_ = attRows.Close()
	}()

	for attRows.Next() {
		var challengeID, status, completedAt, googleAvatar string
		var player PlayerInfo
		var guessesUsed int
		var elapsedMs int64
		var isChildInt int
		if err := attRows.Scan(
			&challengeID,
			&player.UserID,
			&status,
			&guessesUsed,
			&elapsedMs,
			&completedAt,
			&player.Nickname,
			&player.AvatarSource,
			&googleAvatar,
			&player.PresetAvatarID,
			&player.Accent,
			&isChildInt,
		); err != nil {
			return nil, fmt.Errorf("scan challenge attempt: %w", err)
		}
		player.IsChild = isChildInt == 1
		player.AvatarURL = formatAvatarURL(player.UserID, player.AvatarSource, googleAvatar)

		idx, ok := indexByID[challengeID]
		if !ok {
			continue
		}
		if player.UserID == caller.info.UserID {
			list[idx].summary.MyStatus = status
			list[idx].summary.MyGuessesUsed = guessesUsed
			list[idx].summary.MyElapsedMs = elapsedMs
		}
		if status == "won" || status == "lost" {
			list[idx].summary.Results = append(list[idx].summary.Results, ResultRow{
				PlayerInfo:  player,
				Status:      status,
				GuessesUsed: guessesUsed,
				ElapsedMs:   elapsedMs,
				CompletedAt: completedAt,
			})
		}
	}
	if err := attRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate challenge attempts: %w", err)
	}

	out := make([]ChallengeSummary, len(list))
	for i := range list {
		sortResultRows(list[i].summary.Results)
		if list[i].summary.IsCreator || list[i].summary.MyStatus == "won" || list[i].summary.MyStatus == "lost" {
			list[i].summary.SecretWord = list[i].secretWord
		}
		out[i] = list[i].summary
	}
	return out, nil
}

// GetChallenge returns the full challenge state and evaluated guess rows for userID.
func (s *Service) GetChallenge(ctx context.Context, userID, challengeID string) (*ChallengeDetail, error) {
	if s.db == nil {
		return nil, fmt.Errorf("challenges database unavailable")
	}
	caller, err := lookupUser(ctx, s.db, userID)
	if err != nil {
		return nil, err
	}
	return s.loadChallengeDetail(ctx, s.db, challengeID, caller)
}

// SubmitGuess validates a guess against the dictionary and Hard Mode, evaluates it, and persists the attempt.
func (s *Service) SubmitGuess(ctx context.Context, userID, challengeID string, in SubmitGuessInput) (*ChallengeDetail, error) {
	if s.db == nil {
		return nil, fmt.Errorf("challenges database unavailable")
	}
	caller, err := lookupUser(ctx, s.db, userID)
	if err != nil {
		return nil, err
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("begin challenge guess tx: %w", err)
	}
	defer func() {
		_ = tx.Rollback()
	}()

	var modeStr, secretWord, creatorID string
	var hardInt int
	err = tx.QueryRowContext(ctx, `
		SELECT mode, secret_word, creator_user_id, hard_mode
		FROM family_word_challenges
		WHERE id = ? AND archived_at IS NULL
	`, strings.TrimSpace(challengeID)).Scan(&modeStr, &secretWord, &creatorID, &hardInt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("query challenge for guess: %w", err)
	}
	if creatorID == caller.info.UserID {
		return nil, ErrCreatorCannotPlay
	}

	cfg, err := wordtiles.ConfigForMode(wordtiles.Mode(modeStr))
	if err != nil {
		return nil, err
	}
	normWord, err := validateDictionaryWord(cfg, in.Word)
	if err != nil {
		return nil, err
	}

	var existingStatus, existingGuessesJSON string
	var prevElapsedMs int64
	err = tx.QueryRowContext(ctx, `
		SELECT status, guesses_json, elapsed_ms
		FROM family_word_challenge_attempts
		WHERE challenge_id = ? AND user_id = ?
	`, challengeID, caller.info.UserID).Scan(&existingStatus, &existingGuessesJSON, &prevElapsedMs)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, fmt.Errorf("query existing attempt: %w", err)
	}
	if err == nil && (existingStatus == "won" || existingStatus == "lost") {
		return nil, ErrAlreadyCompleted
	}

	var priorWords []string
	if existingGuessesJSON != "" {
		if jsonErr := json.Unmarshal([]byte(existingGuessesJSON), &priorWords); jsonErr != nil {
			return nil, fmt.Errorf("parse prior guesses: %w", jsonErr)
		}
	}
	if len(priorWords) >= cfg.MaxGuesses {
		return nil, ErrAlreadyCompleted
	}

	history := make([]wordtiles.EvaluatedGuess, 0, len(priorWords))
	for _, w := range priorWords {
		states, evalErr := wordtiles.EvaluateGuess(secretWord, w)
		if evalErr != nil {
			return nil, evalErr
		}
		history = append(history, wordtiles.EvaluatedGuess{Word: w, States: states})
	}

	if hardInt == 1 {
		if hmErr := wordtiles.ValidateHardMode(history, normWord); hmErr != nil {
			var viol *wordtiles.HardModeViolation
			if errors.As(hmErr, &viol) {
				return nil, &HardModeError{Message: viol.Message}
			}
			return nil, hmErr
		}
	}

	states, err := wordtiles.EvaluateGuess(secretWord, normWord)
	if err != nil {
		return nil, err
	}
	allWords := append(priorWords, normWord)
	encodedGuesses, err := json.Marshal(allWords)
	if err != nil {
		return nil, fmt.Errorf("marshal guesses: %w", err)
	}

	won := true
	for _, st := range states {
		if st != wordtiles.TileCorrect {
			won = false
			break
		}
	}

	nextStatus := "playing"
	var completedAtArg any
	nowStr := s.now().UTC().Format(canonicalTimestampLayout)
	if won {
		nextStatus = "won"
		completedAtArg = nowStr
	} else if len(allWords) >= cfg.MaxGuesses {
		nextStatus = "lost"
		completedAtArg = nowStr
	}

	clampedElapsed := in.ElapsedMs
	if clampedElapsed < prevElapsedMs {
		clampedElapsed = prevElapsedMs
	}
	if clampedElapsed < 0 {
		clampedElapsed = 0
	}
	if clampedElapsed > maxElapsedMs {
		clampedElapsed = maxElapsedMs
	}

	if _, err := tx.ExecContext(ctx, `
		INSERT INTO family_word_challenge_attempts (
			challenge_id, user_id, guesses_json, status, guesses_used, elapsed_ms, updated_at, completed_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (challenge_id, user_id) DO UPDATE SET
			guesses_json = excluded.guesses_json,
			status = excluded.status,
			guesses_used = excluded.guesses_used,
			elapsed_ms = excluded.elapsed_ms,
			updated_at = excluded.updated_at,
			completed_at = excluded.completed_at
	`, challengeID, caller.info.UserID, string(encodedGuesses), nextStatus, len(allWords), clampedElapsed, nowStr, completedAtArg); err != nil {
		return nil, fmt.Errorf("upsert challenge attempt: %w", err)
	}

	detail, err := s.loadChallengeDetail(ctx, tx, challengeID, caller)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("commit challenge guess tx: %w", err)
	}
	return detail, nil
}

// ArchiveChallenge soft-deletes a family challenge when requested by its creator or an admin.
func (s *Service) ArchiveChallenge(ctx context.Context, userID, challengeID string) error {
	if s.db == nil {
		return fmt.Errorf("challenges database unavailable")
	}
	caller, err := lookupUser(ctx, s.db, userID)
	if err != nil {
		return err
	}

	var creatorID string
	err = s.db.QueryRowContext(ctx, `
		SELECT creator_user_id
		FROM family_word_challenges
		WHERE id = ? AND archived_at IS NULL
	`, strings.TrimSpace(challengeID)).Scan(&creatorID)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("query challenge for archive: %w", err)
	}

	if creatorID != caller.info.UserID && caller.role != "admin" {
		return ErrForbidden
	}

	nowStr := s.now().UTC().Format(canonicalTimestampLayout)
	if _, err := s.db.ExecContext(ctx, `
		UPDATE family_word_challenges
		SET archived_at = ?
		WHERE id = ? AND archived_at IS NULL
	`, nowStr, strings.TrimSpace(challengeID)); err != nil {
		return fmt.Errorf("archive challenge: %w", err)
	}
	return nil
}

func (s *Service) loadChallengeDetail(ctx context.Context, q queryRower, challengeID string, caller userRecord) (*ChallengeDetail, error) {
	var detail ChallengeDetail
	var secretWord, creatorGoogleAvatar string
	var hardInt, creatorIsChildInt int
	err := q.QueryRowContext(ctx, `
		SELECT c.id, c.mode, c.secret_word, c.hard_mode, c.created_at,
		       u.id, u.nickname, u.avatar_source, u.google_avatar_url, u.preset_avatar_id, u.accent, u.is_child
		FROM family_word_challenges c
		JOIN users u ON u.id = c.creator_user_id
		WHERE c.id = ? AND c.archived_at IS NULL
	`, strings.TrimSpace(challengeID)).Scan(
		&detail.ID,
		&detail.Mode,
		&secretWord,
		&hardInt,
		&detail.CreatedAt,
		&detail.Creator.UserID,
		&detail.Creator.Nickname,
		&detail.Creator.AvatarSource,
		&creatorGoogleAvatar,
		&detail.Creator.PresetAvatarID,
		&detail.Creator.Accent,
		&creatorIsChildInt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("load challenge detail: %w", err)
	}

	cfg, err := wordtiles.ConfigForMode(wordtiles.Mode(detail.Mode))
	if err != nil {
		return nil, err
	}
	detail.Creator.IsChild = creatorIsChildInt == 1
	detail.Creator.AvatarURL = formatAvatarURL(detail.Creator.UserID, detail.Creator.AvatarSource, creatorGoogleAvatar)
	detail.WordLength = cfg.WordLength
	detail.MaxGuesses = cfg.MaxGuesses
	detail.HardMode = hardInt == 1
	detail.IsCreator = detail.Creator.UserID == caller.info.UserID
	detail.CanArchive = detail.IsCreator || caller.role == "admin"
	detail.MyStatus = "not_started"
	detail.Results = []ResultRow{}
	detail.Rows = []wordtiles.EvaluatedGuess{}

	attRows, err := q.QueryContext(ctx, `
		SELECT a.user_id, a.guesses_json, a.status, a.guesses_used, a.elapsed_ms,
		       COALESCE(a.completed_at, ''), u.nickname, u.avatar_source, u.google_avatar_url, u.preset_avatar_id, u.accent, u.is_child
		FROM family_word_challenge_attempts a
		JOIN users u ON u.id = a.user_id
		WHERE a.challenge_id = ?
	`, detail.ID)
	if err != nil {
		return nil, fmt.Errorf("query challenge detail attempts: %w", err)
	}
	defer func() {
		_ = attRows.Close()
	}()

	var callerGuessesJSON string
	for attRows.Next() {
		var player PlayerInfo
		var guessesJSON, status, completedAt, googleAvatar string
		var guessesUsed int
		var elapsedMs int64
		var isChildInt int
		if err := attRows.Scan(
			&player.UserID,
			&guessesJSON,
			&status,
			&guessesUsed,
			&elapsedMs,
			&completedAt,
			&player.Nickname,
			&player.AvatarSource,
			&googleAvatar,
			&player.PresetAvatarID,
			&player.Accent,
			&isChildInt,
		); err != nil {
			return nil, fmt.Errorf("scan challenge detail attempt: %w", err)
		}
		player.IsChild = isChildInt == 1
		player.AvatarURL = formatAvatarURL(player.UserID, player.AvatarSource, googleAvatar)

		if player.UserID == caller.info.UserID {
			detail.MyStatus = status
			detail.MyGuessesUsed = guessesUsed
			detail.MyElapsedMs = elapsedMs
			callerGuessesJSON = guessesJSON
		}
		if status == "won" || status == "lost" {
			detail.Results = append(detail.Results, ResultRow{
				PlayerInfo:  player,
				Status:      status,
				GuessesUsed: guessesUsed,
				ElapsedMs:   elapsedMs,
				CompletedAt: completedAt,
			})
		}
	}
	if err := attRows.Err(); err != nil {
		return nil, fmt.Errorf("iterate challenge detail attempts: %w", err)
	}

	if callerGuessesJSON != "" {
		var words []string
		if err := json.Unmarshal([]byte(callerGuessesJSON), &words); err != nil {
			return nil, fmt.Errorf("parse caller guesses: %w", err)
		}
		for _, w := range words {
			states, evalErr := wordtiles.EvaluateGuess(secretWord, w)
			if evalErr != nil {
				return nil, evalErr
			}
			detail.Rows = append(detail.Rows, wordtiles.EvaluatedGuess{
				Word:   w,
				States: states,
			})
		}
	}

	sortResultRows(detail.Results)
	if detail.IsCreator || detail.MyStatus == "won" || detail.MyStatus == "lost" {
		detail.SecretWord = secretWord
	}
	return &detail, nil
}

func sortResultRows(rows []ResultRow) {
	sort.Slice(rows, func(i, j int) bool {
		if rows[i].Status != rows[j].Status {
			return rows[i].Status == "won"
		}
		if rows[i].GuessesUsed != rows[j].GuessesUsed {
			return rows[i].GuessesUsed < rows[j].GuessesUsed
		}
		if rows[i].ElapsedMs != rows[j].ElapsedMs {
			return rows[i].ElapsedMs < rows[j].ElapsedMs
		}
		return rows[i].CompletedAt < rows[j].CompletedAt
	})
}
