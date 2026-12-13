package wordsearch

import (
	"fmt"
	"sort"
	"strings"
)

// ValidateSelection checks whether sel forms a straight horizontal, vertical, or 45-degree
// diagonal line on p whose letters (forward or reversed) match one of p.Words.
func ValidateSelection(p Puzzle, sel Selection) (string, bool) {
	if !isValidPuzzleGrid(p) {
		return "", false
	}
	if !inBounds(p, sel.Start) || !inBounds(p, sel.End) {
		return "", false
	}

	dRow := sel.End.Row - sel.Start.Row
	dCol := sel.End.Col - sel.Start.Col
	if dRow == 0 && dCol == 0 {
		return "", false
	}

	absRow := absInt(dRow)
	absCol := absInt(dCol)
	if dRow != 0 && dCol != 0 && absRow != absCol {
		return "", false
	}

	steps := max(absRow, absCol)
	stepR := signInt(dRow)
	stepC := signInt(dCol)

	forward := make([]byte, steps+1)
	for i := range steps + 1 {
		r := sel.Start.Row + i*stepR
		c := sel.Start.Col + i*stepC
		forward[i] = p.Grid[r][c]
	}

	fwdWord := string(forward)
	revBytes := make([]byte, len(forward))
	for i := range forward {
		revBytes[i] = forward[len(forward)-1-i]
	}
	revWord := string(revBytes)

	for _, target := range p.Words {
		norm := strings.ToUpper(strings.TrimSpace(target))
		if fwdWord == norm || revWord == norm {
			return norm, true
		}
	}
	return "", false
}

// VerifySession authoritatively replays submitted selections against p and confirms every
// target word in p.Words has been uniquely found without invalid or duplicate selections.
func VerifySession(p Puzzle, selections []Selection) (VerifyResult, error) {
	if !isValidPuzzleGrid(p) || len(p.Words) == 0 {
		return VerifyResult{}, ErrInvalidPuzzle
	}

	targetSet := make(map[string]struct{}, len(p.Words))
	for _, w := range p.Words {
		targetSet[strings.ToUpper(strings.TrimSpace(w))] = struct{}{}
	}

	foundSet := make(map[string]struct{}, len(targetSet))
	foundWords := make([]string, 0, len(selections))

	for idx, sel := range selections {
		matched, ok := ValidateSelection(p, sel)
		if !ok {
			return VerifyResult{FoundWords: foundWords}, fmt.Errorf("%w at selection %d", ErrInvalidSelection, idx)
		}
		if _, dup := foundSet[matched]; dup {
			return VerifyResult{FoundWords: foundWords}, fmt.Errorf("%w: %s", ErrDuplicateWord, matched)
		}
		foundSet[matched] = struct{}{}
		foundWords = append(foundWords, matched)
	}

	missing := make([]string, 0)
	for w := range targetSet {
		if _, ok := foundSet[w]; !ok {
			missing = append(missing, w)
		}
	}
	sort.Strings(missing)

	if len(missing) > 0 {
		return VerifyResult{
			Valid:        false,
			FoundWords:   foundWords,
			MissingWords: missing,
		}, ErrIncompleteSession
	}

	return VerifyResult{
		Valid:      true,
		FoundWords: foundWords,
	}, nil
}

func isValidPuzzleGrid(p Puzzle) bool {
	if p.Rows <= 0 || p.Cols <= 0 || len(p.Grid) != p.Rows {
		return false
	}
	for _, row := range p.Grid {
		if len(row) != p.Cols {
			return false
		}
	}
	return true
}

func inBounds(p Puzzle, c Coord) bool {
	return c.Row >= 0 && c.Row < p.Rows && c.Col >= 0 && c.Col < p.Cols
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func signInt(v int) int {
	if v > 0 {
		return 1
	}
	if v < 0 {
		return -1
	}
	return 0
}
