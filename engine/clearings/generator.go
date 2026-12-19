package clearings

import (
	"fmt"
	"hash/fnv"
	"time"
)

const (
	dateLayout  = "2006-01-02"
	maxAttempts = 10_000
)

// splitMix64 is a local, deterministic, allocation-free PRNG.
type splitMix64 struct {
	state uint64
}

func newSplitMix64(seed uint64) *splitMix64 {
	return &splitMix64{state: seed}
}

func (r *splitMix64) nextUint64() uint64 {
	r.state += 0x9e3779b97f4a7c15
	z := r.state
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	return z ^ (z >> 31)
}

func (r *splitMix64) nextIntn(n int) int {
	if n <= 1 {
		return 0
	}
	return int(r.nextUint64() % uint64(n))
}

func hashDailySeed(date string, diff Difficulty) uint64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte("hearthside:clearings:daily:v1:"))
	_, _ = h.Write([]byte(date))
	_, _ = h.Write([]byte(":"))
	_, _ = h.Write([]byte(diff))
	_, _ = h.Write([]byte(":"))
	_, _ = h.Write([]byte(EngineVersion))
	return h.Sum64()
}

func validateDateKey(date string) error {
	if len(date) != len(dateLayout) {
		return ErrInvalidDate
	}
	parsed, err := time.Parse(dateLayout, date)
	if err != nil || parsed.Format(dateLayout) != date {
		return ErrInvalidDate
	}
	return nil
}

// Generate deterministically builds a 100% no-guess Clearings puzzle for (seed, difficulty)
// with an interior safe starting cell whose 3x3 neighborhood is mine-free.
func Generate(seed uint64, diff Difficulty) (Puzzle, error) {
	cfg, err := ConfigForDifficulty(diff)
	if err != nil {
		return Puzzle{}, err
	}

	rng := newSplitMix64(seed)
	total := cfg.Rows * cfg.Cols
	startRow := 1 + rng.nextIntn(max(1, cfg.Rows-2))
	startCol := 1 + rng.nextIntn(max(1, cfg.Cols-2))

	candidates := make([]int, 0, total-9)
	for r := range cfg.Rows {
		for c := range cfg.Cols {
			if r >= startRow-1 && r <= startRow+1 && c >= startCol-1 && c <= startCol+1 {
				continue
			}
			candidates = append(candidates, r*cfg.Cols+c)
		}
	}

	if cfg.MineCount > len(candidates) {
		return Puzzle{}, ErrInvalidBoard
	}

	mines := make([]bool, total)
	for range maxAttempts {
		clear(mines)
		// Deterministic partial Fisher-Yates shuffle to select exactly MineCount cells.
		for i := range cfg.MineCount {
			j := i + rng.nextIntn(len(candidates)-i)
			candidates[i], candidates[j] = candidates[j], candidates[i]
			mines[candidates[i]] = true
		}

		if IsSolvableNoGuess(cfg.Rows, cfg.Cols, mines, startRow, startCol) {
			out := make([]bool, total)
			copy(out, mines)
			return Puzzle{
				ID:            fmt.Sprintf("clearings-gen-%s-%x-v1", cfg.Difficulty, seed),
				Difficulty:    cfg.Difficulty,
				Rows:          cfg.Rows,
				Cols:          cfg.Cols,
				MineCount:     cfg.MineCount,
				StartRow:      startRow,
				StartCol:      startCol,
				TotalSafe:     cfg.TotalSafe,
				Mines:         out,
				Seed:          seed,
				EngineVersion: EngineVersion,
			}, nil
		}
	}

	return Puzzle{}, ErrGenerationFailed
}

// DailyPuzzle deterministically returns the canonical Daily Clearings board for (date, difficulty, EngineVersion).
func DailyPuzzle(date string, diff Difficulty) (Puzzle, error) {
	if err := validateDateKey(date); err != nil {
		return Puzzle{}, err
	}
	parsed, err := ParseDifficulty(string(diff))
	if err != nil {
		return Puzzle{}, err
	}
	seed := hashDailySeed(date, parsed)
	p, err := Generate(seed, parsed)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = fmt.Sprintf("clearings-daily-%s-%s-v1", date, parsed)
	p.DailyDate = date
	return p, nil
}

// PracticePuzzle returns a deterministic Unlimited/H2H Clearings board for (seed, difficulty).
func PracticePuzzle(seed uint64, diff Difficulty) (Puzzle, error) {
	parsed, err := ParseDifficulty(string(diff))
	if err != nil {
		return Puzzle{}, err
	}
	p, err := Generate(seed, parsed)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = fmt.Sprintf("clearings-practice-%s-%x-v1", parsed, seed)
	return p, nil
}
