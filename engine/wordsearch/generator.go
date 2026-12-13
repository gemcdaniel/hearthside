package wordsearch

import (
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"math/rand/v2"
	"sort"
	"strings"
	"time"

	"github.com/gemcdaniel/hearthside/engine/wordsearch/packs"
)

// Weighted English letter frequency table (~1000 entries total) for natural-looking filler cells.
var weightedLetters = buildWeightedLetters()

func buildWeightedLetters() []byte {
	weights := []struct {
		ch byte
		w  int
	}{
		{'E', 120}, {'T', 91}, {'A', 81}, {'O', 75}, {'I', 70}, {'N', 67},
		{'S', 63}, {'H', 61}, {'R', 60}, {'D', 43}, {'L', 40}, {'C', 28},
		{'U', 28}, {'M', 24}, {'W', 24}, {'F', 22}, {'G', 20}, {'Y', 20},
		{'P', 19}, {'B', 15}, {'V', 10}, {'K', 8}, {'J', 2}, {'X', 2},
		{'Q', 1}, {'Z', 1},
	}
	total := 0
	for _, entry := range weights {
		total += entry.w
	}
	out := make([]byte, 0, total)
	for _, entry := range weights {
		for range entry.w {
			out = append(out, entry.ch)
		}
	}
	return out
}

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

// DailyPuzzle deterministically generates the canonical Daily Word Search puzzle for (date, difficulty).
func DailyPuzzle(date string, difficulty Difficulty) (Puzzle, error) {
	if !isValidDailyDate(date) {
		return Puzzle{}, ErrInvalidDate
	}
	diff, err := ParseDifficulty(string(difficulty))
	if err != nil {
		return Puzzle{}, err
	}

	seed := deriveSeed("wordsearch-daily", EngineVersion, date, string(diff))
	themes := packs.DefaultThemeIDs()
	themeIdx := deriveSeed("wordsearch-daily-theme", EngineVersion, date, string(diff)) % uint64(len(themes))
	themeID := themes[themeIdx]

	p, err := Generate(seed, diff, themeID)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = fmt.Sprintf("wordsearch:daily:%s:%s:%s", date, diff, EngineVersion)
	p.DailyDate = date
	return p, nil
}

// PracticePuzzle deterministically generates an Unlimited/Practice or H2H Word Search puzzle.
func PracticePuzzle(seed uint64, difficulty Difficulty, theme string) (Puzzle, error) {
	p, err := Generate(seed, difficulty, theme)
	if err != nil {
		return Puzzle{}, err
	}
	p.ID = fmt.Sprintf("wordsearch:practice:%s:%s:%d:%s", p.Difficulty, p.Theme, seed, EngineVersion)
	return p, nil
}

// Generate deterministically creates a Word Search puzzle for the given seed, difficulty, and theme.
// Empty theme or "random" picks a theme deterministically from the seed.
func Generate(seed uint64, difficulty Difficulty, theme string) (Puzzle, error) {
	diff, err := ParseDifficulty(string(difficulty))
	if err != nil {
		return Puzzle{}, err
	}
	cfg, err := ConfigForDifficulty(diff)
	if err != nil {
		return Puzzle{}, err
	}

	pack, err := resolveThemePack(seed, theme)
	if err != nil {
		return Puzzle{}, err
	}

	candidates := collectCandidateWords(pack.Words, cfg.MaxWordLen)
	if len(candidates) < cfg.MaxWords {
		if genPack, ok := packs.ThemeByID("general"); ok {
			candidates = mergeCandidateWords(candidates, genPack.Words, cfg.MaxWordLen)
		}
	}

	// Try up to 16 deterministic layout attempts if dense overlaps stall placement.
	for attempt := range uint64(16) {
		rng := newRNG(seed + attempt*0x9e3779b97f4a7c15)
		targetCount := cfg.MinWords + rng.IntN(cfg.MaxWords-cfg.MinWords+1)
		selected := selectTargetWords(rng, candidates, targetCount)
		if len(selected) < cfg.MinWords {
			continue
		}

		grid, placements, ok := placeAllWords(rng, cfg, selected)
		if !ok {
			continue
		}

		fillEmptyCells(rng, cfg, grid, selected)

		rows := make([]string, cfg.Rows)
		for r := range cfg.Rows {
			rows[r] = string(grid[r])
		}

		sortedWords := make([]string, len(selected))
		copy(sortedWords, selected)
		sort.Strings(sortedWords)

		sort.Slice(placements, func(i, j int) bool {
			return placements[i].Word < placements[j].Word
		})

		return Puzzle{
			ID:            fmt.Sprintf("wordsearch:%s:%s:%d:%s", diff, pack.ID, seed, EngineVersion),
			Difficulty:    diff,
			Theme:         pack.ID,
			ThemeName:     pack.Name,
			Rows:          cfg.Rows,
			Cols:          cfg.Cols,
			Grid:          rows,
			Words:         sortedWords,
			Placements:    placements,
			Seed:          seed,
			EngineVersion: EngineVersion,
		}, nil
	}

	return Puzzle{}, fmt.Errorf("%w: unable to place target words", ErrInvalidPuzzle)
}

func resolveThemePack(seed uint64, theme string) (packs.ThemePack, error) {
	trimmed := strings.ToLower(strings.TrimSpace(theme))
	if trimmed == "" || trimmed == "random" {
		ids := packs.DefaultThemeIDs()
		idx := seed % uint64(len(ids))
		pack, ok := packs.ThemeByID(ids[idx])
		if !ok {
			return packs.ThemePack{}, ErrInvalidTheme
		}
		return pack, nil
	}
	pack, ok := packs.ThemeByID(trimmed)
	if !ok {
		return packs.ThemePack{}, ErrInvalidTheme
	}
	return pack, nil
}

func collectCandidateWords(words []string, maxLen int) []string {
	out := make([]string, 0, len(words))
	for _, w := range words {
		if len(w) >= 3 && len(w) <= maxLen {
			out = append(out, w)
		}
	}
	return out
}

func mergeCandidateWords(primary, extra []string, maxLen int) []string {
	seen := make(map[string]struct{}, len(primary))
	out := make([]string, 0, len(primary)+len(extra))
	for _, w := range primary {
		seen[w] = struct{}{}
		out = append(out, w)
	}
	for _, w := range extra {
		if len(w) < 3 || len(w) > maxLen {
			continue
		}
		if _, dup := seen[w]; dup {
			continue
		}
		seen[w] = struct{}{}
		out = append(out, w)
	}
	return out
}

func selectTargetWords(rng *rand.Rand, candidates []string, count int) []string {
	pool := make([]string, len(candidates))
	copy(pool, candidates)
	rng.Shuffle(len(pool), func(i, j int) {
		pool[i], pool[j] = pool[j], pool[i]
	})

	selected := make([]string, 0, count)
	for _, candidate := range pool {
		if conflictsWithSelected(candidate, selected) {
			continue
		}
		selected = append(selected, candidate)
		if len(selected) == count {
			break
		}
	}
	return selected
}

func conflictsWithSelected(candidate string, selected []string) bool {
	for _, existing := range selected {
		if strings.Contains(existing, candidate) || strings.Contains(candidate, existing) {
			return true
		}
	}
	return false
}

type placementOption struct {
	start    Coord
	dir      Direction
	overlaps int
}

func placeAllWords(rng *rand.Rand, cfg DifficultyConfig, words []string) ([][]byte, []Placement, bool) {
	ordered := make([]string, len(words))
	copy(ordered, words)
	sort.SliceStable(ordered, func(i, j int) bool {
		return len(ordered[i]) > len(ordered[j])
	})

	grid := make([][]byte, cfg.Rows)
	for r := range cfg.Rows {
		grid[r] = make([]byte, cfg.Cols)
	}

	placements := make([]Placement, 0, len(ordered))
	dirCounts := make(map[Direction]int, len(cfg.Directions))
	for _, word := range ordered {
		options := findPlacementOptions(grid, cfg, word)
		if len(options) == 0 {
			return nil, nil, false
		}
		chosen := pickBalancedPlacementOption(rng, cfg.Directions, options, dirCounts)
		dirCounts[chosen.dir]++
		for i := range len(word) {
			r := chosen.start.Row + i*chosen.dir.DRow
			c := chosen.start.Col + i*chosen.dir.DCol
			grid[r][c] = word[i]
		}
		endRow := chosen.start.Row + (len(word)-1)*chosen.dir.DRow
		endCol := chosen.start.Col + (len(word)-1)*chosen.dir.DCol
		placements = append(placements, Placement{
			Word:  word,
			Start: chosen.start,
			End:   Coord{Row: endRow, Col: endCol},
		})
	}
	return grid, placements, true
}

func findPlacementOptions(grid [][]byte, cfg DifficultyConfig, word string) []placementOption {
	options := make([]placementOption, 0, 32)
	wLen := len(word)
	for _, dir := range cfg.Directions {
		for r := range cfg.Rows {
			endR := r + (wLen-1)*dir.DRow
			if endR < 0 || endR >= cfg.Rows {
				continue
			}
			for c := range cfg.Cols {
				endC := c + (wLen-1)*dir.DCol
				if endC < 0 || endC >= cfg.Cols {
					continue
				}
				overlaps, ok := checkWordFit(grid, word, r, c, dir)
				if ok {
					options = append(options, placementOption{
						start:    Coord{Row: r, Col: c},
						dir:      dir,
						overlaps: overlaps,
					})
				}
			}
		}
	}
	return options
}

func checkWordFit(grid [][]byte, word string, startR, startC int, dir Direction) (int, bool) {
	overlaps := 0
	for i := range len(word) {
		r := startR + i*dir.DRow
		c := startC + i*dir.DCol
		existing := grid[r][c]
		if existing != 0 {
			if existing != word[i] {
				return 0, false
			}
			overlaps++
		}
	}
	return overlaps, true
}

func pickBalancedPlacementOption(
	rng *rand.Rand,
	allowedDirs []Direction,
	options []placementOption,
	dirCounts map[Direction]int,
) placementOption {
	byDir := make(map[Direction][]placementOption, len(allowedDirs))
	for _, opt := range options {
		byDir[opt.dir] = append(byDir[opt.dir], opt)
	}

	minCount := -1
	for _, dir := range allowedDirs {
		if len(byDir[dir]) == 0 {
			continue
		}
		if minCount < 0 || dirCounts[dir] < minCount {
			minCount = dirCounts[dir]
		}
	}

	leastUsedDirs := make([]Direction, 0, len(allowedDirs))
	for _, dir := range allowedDirs {
		if len(byDir[dir]) > 0 && dirCounts[dir] == minCount {
			leastUsedDirs = append(leastUsedDirs, dir)
		}
	}

	candidateDirs := leastUsedDirs
	// Preserve organic letter intersections ~60% of the time among least-used directions.
	if rng.IntN(10) < 6 {
		overlappingDirs := make([]Direction, 0, len(leastUsedDirs))
		for _, dir := range leastUsedDirs {
			hasOverlap := false
			for _, opt := range byDir[dir] {
				if opt.overlaps > 0 {
					hasOverlap = true
					break
				}
			}
			if hasOverlap {
				overlappingDirs = append(overlappingDirs, dir)
			}
		}
		if len(overlappingDirs) > 0 {
			candidateDirs = overlappingDirs
		}
	}

	chosenDir := candidateDirs[rng.IntN(len(candidateDirs))]
	return pickPlacementOption(rng, byDir[chosenDir])
}

func pickPlacementOption(rng *rand.Rand, options []placementOption) placementOption {
	// Prefer placements with letter intersections ~60% of the time while preserving spread.
	if rng.IntN(10) < 6 {
		bestOverlap := 0
		for _, opt := range options {
			if opt.overlaps > bestOverlap {
				bestOverlap = opt.overlaps
			}
		}
		if bestOverlap > 0 {
			overlapping := make([]placementOption, 0, len(options))
			for _, opt := range options {
				if opt.overlaps == bestOverlap {
					overlapping = append(overlapping, opt)
				}
			}
			return overlapping[rng.IntN(len(overlapping))]
		}
	}
	return options[rng.IntN(len(options))]
}

func fillEmptyCells(rng *rand.Rand, cfg DifficultyConfig, grid [][]byte, words []string) {
	// Track total expected count of each target word (exactly 1 across the whole grid).
	for r := range cfg.Rows {
		for c := range cfg.Cols {
			if grid[r][c] != 0 {
				continue
			}
			grid[r][c] = pickSafeFillerLetter(rng, cfg, grid, r, c, words)
		}
	}
}

func pickSafeFillerLetter(
	rng *rand.Rand,
	cfg DifficultyConfig,
	grid [][]byte,
	row, col int,
	words []string,
) byte {
	// Try 12 weighted random picks first, then fall back across A-Z deterministically.
	for range 12 {
		ch := weightedLetters[rng.IntN(len(weightedLetters))]
		grid[row][col] = ch
		if !formsExtraWordThroughCell(cfg, grid, row, col, words) {
			return ch
		}
	}
	startIdx := rng.IntN(26)
	for offset := range 26 {
		ch := byte('A' + (startIdx+offset)%26)
		grid[row][col] = ch
		if !formsExtraWordThroughCell(cfg, grid, row, col, words) {
			return ch
		}
	}
	// Fallback (virtually unreachable on 3+ letter words).
	return byte('A' + startIdx)
}

func formsExtraWordThroughCell(
	cfg DifficultyConfig,
	grid [][]byte,
	row, col int,
	words []string,
) bool {
	// Check every line passing through (row, col) in all 8 directions for any target word.
	// Note: because target words were already placed before fillEmptyCells started, any target
	// word newly completed by setting an empty cell at (row, col) is guaranteed to be a duplicate.
	wordSet := make(map[string]struct{}, len(words))
	maxLen := 0
	for _, w := range words {
		wordSet[w] = struct{}{}
		if len(w) > maxLen {
			maxLen = len(w)
		}
	}

	for _, dir := range hardDirections {
		// Walk backward up to maxLen-1 cells from (row, col) along -dir, then scan segments.
		for back := range maxLen {
			startR := row - back*dir.DRow
			startC := col - back*dir.DCol
			if startR < 0 || startR >= cfg.Rows || startC < 0 || startC >= cfg.Cols {
				break
			}
			var buf [12]byte
			for length := 1; length <= maxLen; length++ {
				endR := startR + (length-1)*dir.DRow
				endC := startC + (length-1)*dir.DCol
				if endR < 0 || endR >= cfg.Rows || endC < 0 || endC >= cfg.Cols {
					break
				}
				ch := grid[endR][endC]
				if ch == 0 {
					break
				}
				buf[length-1] = ch
				// Only segments that reach or pass through (row, col) matter.
				if length >= 3 && length-1 >= back {
					if _, match := wordSet[string(buf[:length])]; match {
						return true
					}
				}
			}
		}
	}
	return false
}
