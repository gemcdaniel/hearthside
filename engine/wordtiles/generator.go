package wordtiles

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"slices"
	"time"

	"github.com/gemcdaniel/hearthside/engine/wordtiles/dict"
)

// Puzzle represents a deterministic Daily or Practice Wordtiles puzzle.
type Puzzle struct {
	ID            string   `json:"id"`
	Mode          Mode     `json:"mode"`
	WordLength    int      `json:"wordLength"`
	BoardCount    int      `json:"boardCount"`
	MaxGuesses    int      `json:"maxGuesses"`
	DailyDate     string   `json:"dailyDate,omitempty"`
	Seed          uint64   `json:"seed"`
	EngineVersion string   `json:"engineVersion"`
	Targets       []string `json:"targets"`
}

// splitMix64 is a local deterministic 64-bit PRNG ensuring Go/WASM parity without global rand state.
type splitMix64 struct {
	state uint64
}

func (r *splitMix64) next() uint64 {
	r.state += 0x9e3779b97f4a7c15
	z := r.state
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	return z ^ (z >> 31)
}

func (r *splitMix64) intn(n int) int {
	return int(r.next() % uint64(n))
}

func validateDailyDate(date string) error {
	if len(date) != 10 {
		return fmt.Errorf("%w: %q", ErrInvalidDate, date)
	}
	parsed, err := time.Parse("2006-01-02", date)
	if err != nil || parsed.Format("2006-01-02") != date {
		return fmt.Errorf("%w: %q", ErrInvalidDate, date)
	}
	return nil
}

func modeSalt(mode Mode) uint64 {
	sum := sha256.Sum256([]byte("hearthside:wordtiles:mode:" + string(mode)))
	return binary.BigEndian.Uint64(sum[:8])
}

func selectTargets(seed uint64, cfg ModeConfig) ([]string, error) {
	totalAnswers := dict.AnswerCount(cfg.WordLength)
	if totalAnswers < cfg.BoardCount {
		return nil, fmt.Errorf("%w: insufficient answers (%d) for %d boards", ErrInvalidMode, totalAnswers, cfg.BoardCount)
	}

	rng := splitMix64{state: seed ^ modeSalt(cfg.Mode) ^ 0x517cc1b727220a95}
	// Warm up a few rounds so small sequential seeds diverge immediately.
	_ = rng.next()
	_ = rng.next()

	targets := make([]string, 0, cfg.BoardCount)
	for len(targets) < cfg.BoardCount {
		idx := rng.intn(totalAnswers)
		word, ok := dict.AnswerAt(cfg.WordLength, idx)
		if !ok {
			return nil, fmt.Errorf("%w: answer index %d out of range", ErrInvalidMode, idx)
		}
		if slices.Contains(targets, word) {
			continue
		}
		targets = append(targets, word)
	}

	return targets, nil
}

// DailySeed derives the deterministic 64-bit seed from (date, mode, EngineVersion).
func DailySeed(date string, mode Mode) (uint64, error) {
	if _, err := ConfigForMode(mode); err != nil {
		return 0, err
	}
	if err := validateDailyDate(date); err != nil {
		return 0, err
	}
	sum := sha256.Sum256([]byte("hearthside:wordtiles:daily:" + EngineVersion + ":" + string(mode) + ":" + date))
	return binary.BigEndian.Uint64(sum[:8]), nil
}

// DailyPuzzle returns the canonical Daily Puzzle for (date, mode, EngineVersion) (D54).
func DailyPuzzle(date string, mode Mode) (Puzzle, error) {
	cfg, err := ConfigForMode(mode)
	if err != nil {
		return Puzzle{}, err
	}
	seed, err := DailySeed(date, mode)
	if err != nil {
		return Puzzle{}, err
	}
	targets, err := selectTargets(seed, cfg)
	if err != nil {
		return Puzzle{}, err
	}
	return Puzzle{
		ID:            fmt.Sprintf("wordtiles:daily:%s:%s:%s", date, mode, EngineVersion),
		Mode:          cfg.Mode,
		WordLength:    cfg.WordLength,
		BoardCount:    cfg.BoardCount,
		MaxGuesses:    cfg.MaxGuesses,
		DailyDate:     date,
		Seed:          seed,
		EngineVersion: EngineVersion,
		Targets:       targets,
	}, nil
}

// PracticePuzzle deterministically generates an Unlimited/Practice or room puzzle from seed and mode.
func PracticePuzzle(seed uint64, mode Mode) (Puzzle, error) {
	cfg, err := ConfigForMode(mode)
	if err != nil {
		return Puzzle{}, err
	}
	targets, err := selectTargets(seed, cfg)
	if err != nil {
		return Puzzle{}, err
	}
	return Puzzle{
		ID:            fmt.Sprintf("wordtiles:practice:%s:%016x:%s", mode, seed, EngineVersion),
		Mode:          cfg.Mode,
		WordLength:    cfg.WordLength,
		BoardCount:    cfg.BoardCount,
		MaxGuesses:    cfg.MaxGuesses,
		Seed:          seed,
		EngineVersion: EngineVersion,
		Targets:       targets,
	}, nil
}
