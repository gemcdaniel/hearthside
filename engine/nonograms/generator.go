package nonograms

import (
	"fmt"
	"hash/fnv"
	"time"

	"github.com/gemcdaniel/hearthside/engine/nonograms/packs"
)

const (
	dateLayout  = "2006-01-02"
	maxAttempts = 4000
)

// splitMix64 is a small, deterministic, allocation-free PRNG local to each generation call.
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

func (r *splitMix64) nextFloat() float64 {
	return float64(r.nextUint64()>>11) / float64(1<<53)
}

func hashDailySeed(date string, diff Difficulty) uint64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte("hearthside:nonograms:daily:v1:"))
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

func countFilled(grid []bool) int {
	total := 0
	for _, v := range grid {
		if v {
			total++
		}
	}
	return total
}

func hasBlankLine(rowClues, colClues [][]int) bool {
	for _, rc := range rowClues {
		if len(rc) == 1 && rc[0] == 0 {
			return true
		}
	}
	for _, cc := range colClues {
		if len(cc) == 1 && cc[0] == 0 {
			return true
		}
	}
	return false
}

// buildCandidateGrid creates a balanced, visually cohesive candidate grid targeting ~45-65% fill density.
func buildCandidateGrid(rng *splitMix64, size int, minDensity, maxDensity float64) []bool {
	grid := make([]bool, size*size)
	targetDensity := minDensity + rng.nextFloat()*(maxDensity-minDensity)

	// Start with subtle organic blobs/strokes to avoid pure TV static.
	blobCount := 2 + size/3
	for range blobCount {
		cr := rng.nextIntn(size)
		cc := rng.nextIntn(size)
		rh := 1 + rng.nextIntn(max(2, size/2))
		rw := 1 + rng.nextIntn(max(2, size/2))
		for r := max(0, cr-rh/2); r <= min(size-1, cr+rh/2); r++ {
			for c := max(0, cc-rw/2); c <= min(size-1, cc+rw/2); c++ {
				if rng.nextFloat() < 0.72 {
					grid[r*size+c] = true
				}
			}
		}
	}

	// Adjust fill density toward target with slight neighbor bias so shapes remain cohesive.
	targetCount := int(targetDensity * float64(size*size))
	curCount := countFilled(grid)

	// Add a gentle horizontal-symmetry flavor on some candidates while keeping asymmetry breaks.
	if rng.nextFloat() < 0.35 {
		for r := range size {
			for c := 0; c < size/2; c++ {
				opp := size - 1 - c
				if grid[r*size+c] != grid[r*size+opp] && rng.nextFloat() < 0.55 {
					grid[r*size+opp] = grid[r*size+c]
				}
			}
		}
		curCount = countFilled(grid)
	}

	for guard := 0; guard < size*size*4 && curCount < targetCount; guard++ {
		idx := rng.nextIntn(size * size)
		if !grid[idx] {
			grid[idx] = true
			curCount++
		}
	}
	for guard := 0; guard < size*size*4 && curCount > targetCount; guard++ {
		idx := rng.nextIntn(size * size)
		if grid[idx] {
			grid[idx] = false
			curCount--
		}
	}

	// Guarantee no empty rows or columns before checking solver uniqueness.
	for r := range size {
		empty := true
		for c := range size {
			if grid[r*size+c] {
				empty = false
				break
			}
		}
		if empty {
			grid[r*size+rng.nextIntn(size)] = true
		}
	}
	for c := range size {
		empty := true
		for r := range size {
			if grid[r*size+c] {
				empty = false
				break
			}
		}
		if empty {
			grid[rng.nextIntn(size)*size+c] = true
		}
	}

	return grid
}

// GenerateProcedural deterministically generates a unique, 100% line-solvable Nonogram
// for seed and difficulty within balanced density bounds (45-65%) and zero blank lines.
func GenerateProcedural(seed uint64, diff Difficulty) (Puzzle, error) {
	cfg, err := ConfigForDifficulty(diff)
	if err != nil {
		return Puzzle{}, err
	}

	rng := newSplitMix64(seed)
	totalCells := cfg.Size * cfg.Size

	for range maxAttempts {
		grid := buildCandidateGrid(rng, cfg.Size, cfg.MinDensity, cfg.MaxDensity)
		filled := countFilled(grid)
		density := float64(filled) / float64(totalCells)
		if density < cfg.MinDensity || density > cfg.MaxDensity {
			continue
		}

		rowClues, colClues := ComputeClues(grid, cfg.Size)
		if hasBlankLine(rowClues, colClues) {
			continue
		}

		if _, unique := SolveLineLogic(rowClues, colClues); !unique {
			continue
		}

		return Puzzle{
			ID:            fmt.Sprintf("nonograms-proc-%s-%x-v1", cfg.Difficulty, seed),
			Difficulty:    cfg.Difficulty,
			Size:          cfg.Size,
			RowClues:      rowClues,
			ColClues:      colClues,
			TotalFilled:   filled,
			Curated:       false,
			Solution:      grid,
			Seed:          seed,
			EngineVersion: EngineVersion,
		}, nil
	}

	return Puzzle{}, ErrGenerationFailed
}

func puzzleFromCurated(pic packs.Picture, id string, diff Difficulty, seed uint64, dailyDate string) (Puzzle, error) {
	grid, err := packs.ParseGrid(pic)
	if err != nil {
		return Puzzle{}, err
	}
	rowClues, colClues := ComputeClues(grid, pic.Size)
	return Puzzle{
		ID:            id,
		Difficulty:    diff,
		Size:          pic.Size,
		RowClues:      rowClues,
		ColClues:      colClues,
		TotalFilled:   countFilled(grid),
		Title:         pic.Title,
		Category:      pic.Category,
		Curated:       true,
		Solution:      grid,
		Seed:          seed,
		DailyDate:     dailyDate,
		EngineVersion: EngineVersion,
	}, nil
}

// DailyPuzzle deterministically returns the canonical Daily Nonogram for (date, difficulty, EngineVersion).
// It draws primarily from the curated pixel-art pack (~70% of dates) with deterministic procedural fallback.
func DailyPuzzle(date string, diff Difficulty) (Puzzle, error) {
	if err := validateDateKey(date); err != nil {
		return Puzzle{}, err
	}
	cfg, err := ConfigForDifficulty(diff)
	if err != nil {
		return Puzzle{}, err
	}

	seed := hashDailySeed(date, cfg.Difficulty)
	id := fmt.Sprintf("nonograms-daily-%s-%s-v1", date, cfg.Difficulty)

	entries := packs.EntriesForSize(cfg.Size)
	if len(entries) > 0 && seed%10 < 7 {
		idx := int((seed / 10) % uint64(len(entries)))
		return puzzleFromCurated(entries[idx], id, cfg.Difficulty, seed, date)
	}

	p, err := GenerateProcedural(seed, cfg.Difficulty)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = id
	p.DailyDate = date
	return p, nil
}

// PracticePuzzle returns a deterministic Unlimited/H2H Nonogram for (seed, difficulty),
// mixing curated cozy pictures and endless procedural puzzles.
func PracticePuzzle(seed uint64, diff Difficulty) (Puzzle, error) {
	cfg, err := ConfigForDifficulty(diff)
	if err != nil {
		return Puzzle{}, err
	}

	id := fmt.Sprintf("nonograms-practice-%s-%x-v1", cfg.Difficulty, seed)
	entries := packs.EntriesForSize(cfg.Size)
	if len(entries) > 0 && seed%3 == 0 {
		idx := int((seed / 3) % uint64(len(entries)))
		return puzzleFromCurated(entries[idx], id, cfg.Difficulty, seed, "")
	}

	p, err := GenerateProcedural(seed, cfg.Difficulty)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = id
	return p, nil
}
