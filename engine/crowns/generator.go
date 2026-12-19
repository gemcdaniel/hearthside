package crowns

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"time"
)

const (
	dateLayout          = "2006-01-02"
	maxGenerateAttempts = 2000
)

type rng64 struct {
	state uint64
}

func newRNG64(seed uint64) *rng64 {
	if seed == 0 {
		seed = 0x9e3779b97f4a7c15
	}
	return &rng64{state: seed}
}

func (r *rng64) nextUint64() uint64 {
	x := r.state
	x ^= x >> 12
	x ^= x << 25
	x ^= x >> 27
	r.state = x
	return x * 0x2545f4914f6cdd1d
}

func (r *rng64) intn(n int) int {
	if n <= 1 {
		return 0
	}
	return int(r.nextUint64() % uint64(n))
}

func deriveDailySeed(date string, diff Difficulty) uint64 {
	h := sha256.New()
	_, _ = fmt.Fprintf(h, "crowns:daily:%s:%s:%s", date, diff, EngineVersion)
	sum := h.Sum(nil)
	seed := binary.BigEndian.Uint64(sum[:8])
	if seed == 0 {
		seed = 1
	}
	return seed
}

func validateDateKey(raw string) error {
	if len(raw) != len(dateLayout) {
		return fmt.Errorf("%w: must be YYYY-MM-DD", ErrInvalidDate)
	}
	parsed, err := time.Parse(dateLayout, raw)
	if err != nil || parsed.Format(dateLayout) != raw {
		return fmt.Errorf("%w: invalid calendar date %q", ErrInvalidDate, raw)
	}
	return nil
}

// DailyPuzzle returns the deterministic Daily Crowns puzzle for (date, difficulty, EngineVersion).
func DailyPuzzle(date string, difficulty Difficulty) (Puzzle, error) {
	if err := validateDateKey(date); err != nil {
		return Puzzle{}, err
	}
	parsedDiff, err := ParseDifficulty(string(difficulty))
	if err != nil {
		return Puzzle{}, err
	}
	seed := deriveDailySeed(date, parsedDiff)
	p, err := Generate(seed, parsedDiff)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = fmt.Sprintf("crowns:daily:%s:%s:%s", date, parsedDiff, EngineVersion)
	p.DailyDate = date
	return p, nil
}

// PracticePuzzle returns a deterministic Crowns puzzle for Unlimited play and H2H rooms.
func PracticePuzzle(seed uint64, difficulty Difficulty) (Puzzle, error) {
	parsedDiff, err := ParseDifficulty(string(difficulty))
	if err != nil {
		return Puzzle{}, err
	}
	p, err := Generate(seed, parsedDiff)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = fmt.Sprintf("crowns:practice:%s:%d:%s", parsedDiff, seed, EngineVersion)
	return p, nil
}

// Generate deterministically builds a unique-solution Crowns puzzle with 4-connected regions.
func Generate(seed uint64, difficulty Difficulty) (Puzzle, error) {
	cfg, err := ConfigForDifficulty(difficulty)
	if err != nil {
		return Puzzle{}, err
	}
	size := cfg.Size
	rng := newRNG64(seed)

	for attempt := 0; attempt < maxGenerateAttempts; attempt++ {
		sol := generateCrownPlacement(size, rng)
		if sol == nil {
			continue
		}
		regions := growContiguousRegions(size, sol, rng)
		if regions == nil {
			continue
		}

		// Try fast local boundary repair when a second solution exists.
		count, alt := solveWithSecond(size, regions, sol)
		if count == 1 {
			return Puzzle{
				ID:            fmt.Sprintf("crowns:%s:%d:%s", cfg.Difficulty, seed, EngineVersion),
				Difficulty:    cfg.Difficulty,
				Size:          size,
				Regions:       regions,
				Solution:      sol,
				Seed:          seed,
				EngineVersion: EngineVersion,
			}, nil
		}

		if count >= 2 && alt != nil {
			if repaired := repairRegions(size, regions, sol, alt, rng); repaired != nil {
				return Puzzle{
					ID:            fmt.Sprintf("crowns:%s:%d:%s", cfg.Difficulty, seed, EngineVersion),
					Difficulty:    cfg.Difficulty,
					Size:          size,
					Regions:       repaired,
					Solution:      sol,
					Seed:          seed,
					EngineVersion: EngineVersion,
				}, nil
			}
		}
	}

	return Puzzle{}, ErrGenerationFailed
}

// generateCrownPlacement finds a valid N-crowns placement (one per row, one per column,
// no two touching orthogonally or diagonally) in randomized row order.
func generateCrownPlacement(size int, rng *rng64) []int {
	sol := make([]int, size)
	colUsed := make([]bool, size)

	var dfs func(row int) bool
	dfs = func(row int) bool {
		if row == size {
			return true
		}
		cols := make([]int, 0, size)
		for c := 0; c < size; c++ {
			if colUsed[c] {
				continue
			}
			if row > 0 {
				diff := c - sol[row-1]
				if diff >= -1 && diff <= 1 {
					continue
				}
			}
			cols = append(cols, c)
		}
		for i := len(cols) - 1; i > 0; i-- {
			j := rng.intn(i + 1)
			cols[i], cols[j] = cols[j], cols[i]
		}
		for _, c := range cols {
			colUsed[c] = true
			sol[row] = c
			if dfs(row + 1) {
				return true
			}
			colUsed[c] = false
		}
		return false
	}

	if !dfs(0) {
		return nil
	}
	return sol
}

// growContiguousRegions expands one 4-connected region per crown cell, biasing selection toward
// smaller regions so the resulting shapes are balanced and organic.
func growContiguousRegions(size int, sol []int, rng *rng64) []int {
	total := size * size
	regions := make([]int, total)
	for i := range regions {
		regions[i] = -1
	}
	regionSizes := make([]int, size)
	for r, c := range sol {
		regions[r*size+c] = r
		regionSizes[r] = 1
	}

	dirs := [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}
	unassigned := total - size

	type candidate struct {
		idx int
		rid int
	}

	cands := make([]candidate, 0, total*2)
	for unassigned > 0 {
		cands = cands[:0]
		minSize := total + 1
		for i := 0; i < total; i++ {
			if regions[i] != -1 {
				continue
			}
			r, c := i/size, i%size
			for _, d := range dirs {
				nr, nc := r+d[0], c+d[1]
				if nr < 0 || nr >= size || nc < 0 || nc >= size {
					continue
				}
				nrid := regions[nr*size+nc]
				if nrid != -1 {
					cands = append(cands, candidate{idx: i, rid: nrid})
					if regionSizes[nrid] < minSize {
						minSize = regionSizes[nrid]
					}
				}
			}
		}
		if len(cands) == 0 {
			return nil
		}

		// Filter to candidates extending one of the smaller regions (adds gentle balance while keeping variety).
		threshold := minSize + 2
		eligible := cands[:0]
		for _, cand := range cands {
			if regionSizes[cand.rid] <= threshold {
				eligible = append(eligible, cand)
			}
		}
		pick := eligible[rng.intn(len(eligible))]
		if regions[pick.idx] == -1 {
			regions[pick.idx] = pick.rid
			regionSizes[pick.rid]++
			unassigned--
		}
	}

	return regions
}

// repairRegions attempts bounded local cell reassignments aimed at breaking alternate solutions
// while keeping every region 4-connected and preserving the canonical crown cells.
func repairRegions(size int, base []int, sol []int, alt []int, rng *rng64) []int {
	regions := append([]int(nil), base...)
	isCrown := make([]bool, size*size)
	for r, c := range sol {
		isCrown[r*size+c] = true
	}
	dirs := [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}
	maxSteps := size * 6

	curAlt := alt
	for step := 0; step < maxSteps; step++ {
		// Pick cells where alt places a crown that differs from sol and reassign them to a
		// neighboring region (breaking alt's region coverage while keeping sol valid).
		var diffCells []int
		for r := 0; r < size; r++ {
			if curAlt[r] != sol[r] {
				diffCells = append(diffCells, r*size+curAlt[r])
			}
		}
		if len(diffCells) == 0 {
			break
		}
		for i := len(diffCells) - 1; i > 0; i-- {
			j := rng.intn(i + 1)
			diffCells[i], diffCells[j] = diffCells[j], diffCells[i]
		}

		changed := false
		for _, idx := range diffCells {
			if isCrown[idx] {
				continue
			}
			oldRid := regions[idx]
			r, c := idx/size, idx%size
			for _, d := range dirs {
				nr, nc := r+d[0], c+d[1]
				if nr < 0 || nr >= size || nc < 0 || nc >= size {
					continue
				}
				newRid := regions[nr*size+nc]
				if newRid == oldRid {
					continue
				}
				// Try reassigning idx -> newRid and check connectivity of oldRid.
				regions[idx] = newRid
				if !IsRegionContiguous(size, regions, oldRid) {
					regions[idx] = oldRid
					continue
				}
				// Reject if this change causes two canonical crowns in the same region (impossible since isCrown[idx]==false).
				cnt, nextAlt := solveWithSecond(size, regions, sol)
				if cnt == 1 {
					return regions
				}
				if cnt >= 2 && nextAlt != nil {
					curAlt = nextAlt
					changed = true
					break
				}
				regions[idx] = oldRid
			}
			if changed {
				break
			}
		}
		if !changed {
			break
		}
	}
	return nil
}
