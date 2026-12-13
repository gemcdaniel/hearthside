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

// Service manages household-scoped Custom Family Word Challenges (D56).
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

type profileRecord struct {
	info    PlayerInfo
	isChild bool
}

func lookupProfile(ctx context.Context, q queryRower, householdID, profileID string) (profileRecord, error) {
	trimmedHH := strings.TrimSpace(householdID)
	trimmedPID := strings.TrimSpace(profileID)
	if trimmedHH == "" || trimmedPID == "" {
		return profileRecord{}, ErrNotFound
	}

	var rec profileRecord
	var ownerHH string
	var isChildInt int
	err := q.QueryRowContext(ctx, `
		SELECT household_id, id, name, avatar_id, accent_color, is_child
		FROM profiles
		WHERE id = ?
	`, trimmedPID).Scan(&ownerHH, &rec.info.ProfileID, &rec.info.ProfileName, &rec.info.AvatarID, &rec.info.AccentColor, &isChildInt)
	if errors.Is(err, sql.ErrNoRows) || ownerHH != trimmedHH {
		return profileRecord{}, ErrNotFound
	}
	if err != nil {
		return profileRecord{}, fmt.Errorf("query profile: %w", err)
	}
	rec.isChild = isChildInt == 1
	rec.info.IsChild = rec.isChild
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

// CreateChallenge validates the secret word against the mode's dictionary and stores a household challenge.
func (s *Service) CreateChallenge(ctx context.Context, householdID string, in CreateInput) (*ChallengeSummary, error) {
	if s.db == nil {
		return nil, fmt.Errorf("challenges database unavailable")
	}
	creator, err := lookupProfile(ctx, s.db, householdID, in.ProfileID)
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
			id, household_id, creator_profile_id, mode, secret_word, hard_mode, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?)
	`, id, householdID, creator.info.ProfileID, string(mode), secretWord, hardModeInt, createdAt); err != nil {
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

// ListChallenges returns active household challenges newest-first, hiding secretWord from unfinished players.
func (s *Service) ListChallenges(ctx context.Context, householdID, profileID string) ([]ChallengeSummary, error) {
	if s.db == nil {
		return nil, fmt.Errorf("challenges database unavailable")
	}
	caller, err := lookupProfile(ctx, s.db, householdID, profileID)
	if err != nil {
		return nil, err
	}

	rows, err := s.db.QueryContext(ctx, `
		SELECT c.id, c.mode, c.secret_word, c.hard_mode, c.created_at,
		       p.id, p.name, p.avatar_id, p.accent_color, p.is_child
		FROM family_word_challenges c
		JOIN profiles p ON p.id = c.creator_profile_id
		WHERE c.household_id = ? AND c.archived_at IS NULL
		ORDER BY c.created_at DESC, c.id DESC
	`, householdID)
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
		if err := rows.Scan(
			&item.summary.ID,
			&item.summary.Mode,
			&item.secretWord,
			&hardInt,
			&item.summary.CreatedAt,
			&item.summary.Creator.ProfileID,
			&item.summary.Creator.ProfileName,
			&item.summary.Creator.AvatarID,
			&item.summary.Creator.AccentColor,
			&creatorIsChildInt,
		); err != nil {
			return nil, fmt.Errorf("scan family challenge: %w", err)
		}
		cfg, cfgErr := wordtiles.ConfigForMode(wordtiles.Mode(item.summary.Mode))
		if cfgErr != nil {
			continue
		}
		item.summary.Creator.IsChild = creatorIsChildInt == 1
		item.summary.WordLength = cfg.WordLength
		item.summary.MaxGuesses = cfg.MaxGuesses
		item.summary.HardMode = hardInt == 1
		item.summary.IsCreator = item.summary.Creator.ProfileID == caller.info.ProfileID
		item.summary.CanArchive = item.summary.IsCreator || !caller.isChild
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
		SELECT a.challenge_id, a.profile_id, a.status, a.guesses_used, a.elapsed_ms,
		       COALESCE(a.completed_at, ''), p.name, p.avatar_id, p.accent_color, p.is_child
		FROM family_word_challenge_attempts a
		JOIN family_word_challenges c ON c.id = a.challenge_id
		JOIN profiles p ON p.id = a.profile_id
		WHERE c.household_id = ? AND c.archived_at IS NULL
	`, householdID)
	if err != nil {
		return nil, fmt.Errorf("query family challenge attempts: %w", err)
	}
	defer func() {
		_ = attRows.Close()
	}()

	for attRows.Next() {
		var challengeID, status, completedAt string
		var player PlayerInfo
		var guessesUsed int
		var elapsedMs int64
		var isChildInt int
		if err := attRows.Scan(
			&challengeID,
			&player.ProfileID,
			&status,
			&guessesUsed,
			&elapsedMs,
			&completedAt,
			&player.ProfileName,
			&player.AvatarID,
			&player.AccentColor,
			&isChildInt,
		); err != nil {
			return nil, fmt.Errorf("scan challenge attempt: %w", err)
		}
		player.IsChild = isChildInt == 1

		idx, ok := indexByID[challengeID]
		if !ok {
			continue
		}
		if player.ProfileID == caller.info.ProfileID {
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

// GetChallenge returns the full challenge state and evaluated guess rows for profileID.
func (s *Service) GetChallenge(ctx context.Context, householdID, challengeID, profileID string) (*ChallengeDetail, error) {
	if s.db == nil {
		return nil, fmt.Errorf("challenges database unavailable")
	}
	caller, err := lookupProfile(ctx, s.db, householdID, profileID)
	if err != nil {
		return nil, err
	}
	return s.loadChallengeDetail(ctx, s.db, householdID, challengeID, caller)
}

// SubmitGuess validates a guess against the dictionary and Hard Mode, evaluates it, and persists the attempt.
func (s *Service) SubmitGuess(ctx context.Context, householdID, challengeID string, in SubmitGuessInput) (*ChallengeDetail, error) {
	if s.db == nil {
		return nil, fmt.Errorf("challenges database unavailable")
	}
	caller, err := lookupProfile(ctx, s.db, householdID, in.ProfileID)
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
		SELECT mode, secret_word, creator_profile_id, hard_mode
		FROM family_word_challenges
		WHERE id = ? AND household_id = ? AND archived_at IS NULL
	`, strings.TrimSpace(challengeID), householdID).Scan(&modeStr, &secretWord, &creatorID, &hardInt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, fmt.Errorf("query challenge for guess: %w", err)
	}
	if creatorID == caller.info.ProfileID {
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
		WHERE challenge_id = ? AND profile_id = ?
	`, challengeID, caller.info.ProfileID).Scan(&existingStatus, &existingGuessesJSON, &prevElapsedMs)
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
			challenge_id, profile_id, guesses_json, status, guesses_used, elapsed_ms, updated_at, completed_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (challenge_id, profile_id) DO UPDATE SET
			guesses_json = excluded.guesses_json,
			status = excluded.status,
			guesses_used = excluded.guesses_used,
			elapsed_ms = excluded.elapsed_ms,
			updated_at = excluded.updated_at,
			completed_at = excluded.completed_at
	`, challengeID, caller.info.ProfileID, string(encodedGuesses), nextStatus, len(allWords), clampedElapsed, nowStr, completedAtArg); err != nil {
		return nil, fmt.Errorf("upsert challenge attempt: %w", err)
	}

	detail, err := s.loadChallengeDetail(ctx, tx, householdID, challengeID, caller)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("commit challenge guess tx: %w", err)
	}
	return detail, nil
}

// ArchiveChallenge soft-deletes a household challenge when requested by its creator or a household adult.
func (s *Service) ArchiveChallenge(ctx context.Context, householdID, challengeID, profileID string) error {
	if s.db == nil {
		return fmt.Errorf("challenges database unavailable")
	}
	caller, err := lookupProfile(ctx, s.db, householdID, profileID)
	if err != nil {
		return err
	}

	var creatorID string
	err = s.db.QueryRowContext(ctx, `
		SELECT creator_profile_id
		FROM family_word_challenges
		WHERE id = ? AND household_id = ? AND archived_at IS NULL
	`, strings.TrimSpace(challengeID), householdID).Scan(&creatorID)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("query challenge for archive: %w", err)
	}

	if creatorID != caller.info.ProfileID && caller.isChild {
		return ErrForbidden
	}

	nowStr := s.now().UTC().Format(canonicalTimestampLayout)
	if _, err := s.db.ExecContext(ctx, `
		UPDATE family_word_challenges
		SET archived_at = ?
		WHERE id = ? AND household_id = ? AND archived_at IS NULL
	`, nowStr, strings.TrimSpace(challengeID), householdID); err != nil {
		return fmt.Errorf("archive challenge: %w", err)
	}
	return nil
}

func (s *Service) loadChallengeDetail(ctx context.Context, q queryRower, householdID, challengeID string, caller profileRecord) (*ChallengeDetail, error) {
	var detail ChallengeDetail
	var secretWord string
	var hardInt, creatorIsChildInt int
	err := q.QueryRowContext(ctx, `
		SELECT c.id, c.mode, c.secret_word, c.hard_mode, c.created_at,
		       p.id, p.name, p.avatar_id, p.accent_color, p.is_child
		FROM family_word_challenges c
		JOIN profiles p ON p.id = c.creator_profile_id
		WHERE c.id = ? AND c.household_id = ? AND c.archived_at IS NULL
	`, strings.TrimSpace(challengeID), householdID).Scan(
		&detail.ID,
		&detail.Mode,
		&secretWord,
		&hardInt,
		&detail.CreatedAt,
		&detail.Creator.ProfileID,
		&detail.Creator.ProfileName,
		&detail.Creator.AvatarID,
		&detail.Creator.AccentColor,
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
	detail.WordLength = cfg.WordLength
	detail.MaxGuesses = cfg.MaxGuesses
	detail.HardMode = hardInt == 1
	detail.IsCreator = detail.Creator.ProfileID == caller.info.ProfileID
	detail.CanArchive = detail.IsCreator || !caller.isChild
	detail.MyStatus = "not_started"
	detail.Results = []ResultRow{}
	detail.Rows = []wordtiles.EvaluatedGuess{}

	attRows, err := q.QueryContext(ctx, `
		SELECT a.profile_id, a.guesses_json, a.status, a.guesses_used, a.elapsed_ms,
		       COALESCE(a.completed_at, ''), p.name, p.avatar_id, p.accent_color, p.is_child
		FROM family_word_challenge_attempts a
		JOIN profiles p ON p.id = a.profile_id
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
		var guessesJSON, status, completedAt string
		var guessesUsed int
		var elapsedMs int64
		var isChildInt int
		if err := attRows.Scan(
			&player.ProfileID,
			&guessesJSON,
			&status,
			&guessesUsed,
			&elapsedMs,
			&completedAt,
			&player.ProfileName,
			&player.AvatarID,
			&player.AccentColor,
			&isChildInt,
		); err != nil {
			return nil, fmt.Errorf("scan challenge detail attempt: %w", err)
		}
		player.IsChild = isChildInt == 1

		if player.ProfileID == caller.info.ProfileID {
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
