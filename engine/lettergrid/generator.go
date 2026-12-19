package lettergrid

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"math/rand/v2"
	"time"
)

// Classic 16-die English letter-cube distribution for Easy 4x4 boards ('Q' expands to "QU").
var classicDice4x4 = [16]string{
	"AAEEGN", "ABBJOO", "ACHOPS", "AFFKPS",
	"AOOTTW", "CIMOTU", "DEILRX", "DELRVY",
	"DISTTY", "EEGHNW", "EEINSU", "EHRTVW",
	"EIOSST", "ELRTTY", "HIMNQU", "HLNNRZ",
}

// Classic 25-die English letter-cube distribution for Hard 5x5 boards ('Q' expands to "QU").
var classicDice5x5 = [25]string{
	"AAAFRS", "AAEEEE", "AAFIRS", "ADENNN", "AEEEEM",
	"AEEGMU", "AEGMNN", "AFIRSY", "BJKQXZ", "CCENST",
	"CEIILT", "CEILPT", "CEIPST", "DDHNOT", "DHHLOR",
	"DHLNOR", "DHLNOR", "EIIITT", "EMOTTT", "ENSSSU",
	"FIPRSY", "GORRVW", "IPRRRY", "NOOTUW", "OOOTTU",
}

const maxGenerateAttempts = 64

func deriveSeed(parts ...string) uint64 {
	h := sha256.New()
	for _, p := range parts {
		_, _ = h.Write([]byte(p))
		_, _ = h.Write([]byte{0})
	}
	sum := h.Sum(nil)
	return binary.LittleEndian.Uint64(sum[:8])
}

func newRNG(seed uint64) *rand.Rand {
	// Mix seed with a fixed odd constant so seed=0 and seed=1 produce distinct streams.
	return rand.New(rand.NewPCG(seed^0x9e3779b97f4a7c15, seed*0xbf58476d1ce4e5b9+1))
}

func isValidDailyDate(date string) bool {
	if len(date) != 10 {
		return false
	}
	_, err := time.Parse("2006-01-02", date)
	return err == nil
}

func rollDice(rng *rand.Rand, dice []string) []string {
	shuffled := make([]string, len(dice))
	copy(shuffled, dice)
	rng.Shuffle(len(shuffled), func(i, j int) {
		shuffled[i], shuffled[j] = shuffled[j], shuffled[i]
	})

	cells := make([]string, len(shuffled))
	for i, die := range shuffled {
		face := die[rng.IntN(len(die))]
		if face == 'Q' {
			cells[i] = "QU"
		} else {
			cells[i] = string(face)
		}
	}
	return cells
}

// Generate deterministically creates a Lettergrid puzzle meeting minimum playable word density.
func Generate(seed uint64, difficulty Difficulty) (Puzzle, error) {
	cfg, err := ConfigForDifficulty(difficulty)
	if err != nil {
		return Puzzle{}, err
	}

	var dice []string
	if cfg.Size == 4 {
		dice = classicDice4x4[:]
	} else {
		dice = classicDice5x5[:]
	}

	var bestPuzzle Puzzle
	hasBest := false

	for attempt := range uint64(maxGenerateAttempts) {
		rng := newRNG(seed + attempt*0x9e3779b97f4a7c15)
		cells := rollDice(rng, dice)

		candidate := Puzzle{
			ID:            fmt.Sprintf("lettergrid:%s:%d:%s", cfg.Difficulty, seed, EngineVersion),
			Difficulty:    cfg.Difficulty,
			Size:          cfg.Size,
			MinWordLen:    cfg.MinWordLen,
			DurationSec:   cfg.DurationSec,
			Cells:         cells,
			Seed:          seed,
			EngineVersion: EngineVersion,
		}

		solved := SolveBoard(candidate)
		totalWords := len(solved)
		maxScore := 0
		for _, sw := range solved {
			maxScore += sw.Score
		}
		candidate.TotalWords = totalWords
		candidate.MaxScore = maxScore

		if !hasBest || totalWords > bestPuzzle.TotalWords {
			bestPuzzle = candidate
			hasBest = true
		}
		if totalWords >= cfg.MinBoardWords {
			return candidate, nil
		}
	}

	if hasBest && bestPuzzle.TotalWords >= cfg.MinBoardWords {
		return bestPuzzle, nil
	}
	return Puzzle{}, fmt.Errorf("%w: unable to roll board meeting minimum word density (%d)", ErrInvalidPuzzle, cfg.MinBoardWords)
}

// DailyPuzzle deterministically generates the canonical Daily Lettergrid puzzle for (date, difficulty).
func DailyPuzzle(date string, difficulty Difficulty) (Puzzle, error) {
	if !isValidDailyDate(date) {
		return Puzzle{}, ErrInvalidDate
	}
	diff, err := ParseDifficulty(string(difficulty))
	if err != nil {
		return Puzzle{}, err
	}

	seed := deriveSeed("lettergrid-daily", EngineVersion, date, string(diff))
	p, err := Generate(seed, diff)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = fmt.Sprintf("lettergrid:daily:%s:%s:%s", date, diff, EngineVersion)
	p.DailyDate = date
	return p, nil
}

// PracticePuzzle deterministically generates an Unlimited/Practice or H2H Lettergrid puzzle.
func PracticePuzzle(seed uint64, difficulty Difficulty) (Puzzle, error) {
	p, err := Generate(seed, difficulty)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = fmt.Sprintf("lettergrid:practice:%s:%d:%s", p.Difficulty, seed, EngineVersion)
	return p, nil
}
