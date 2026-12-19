package lettergrid

import (
	"fmt"
	"sort"
	"strings"

	"github.com/gemcdaniel/hearthside/engine/lettergrid/dict"
)

var neighborOffsets = [8][2]int{
	{-1, -1}, {-1, 0}, {-1, 1},
	{0, -1}, {0, 1},
	{1, -1}, {1, 0}, {1, 1},
}

func isValidCellValue(cell string) bool {
	if len(cell) == 1 {
		return cell[0] >= 'A' && cell[0] <= 'Z'
	}
	return cell == "QU"
}

func isValidPuzzle(p Puzzle) bool {
	if p.Size != 4 && p.Size != 5 {
		return false
	}
	if len(p.Cells) != p.Size*p.Size {
		return false
	}
	if p.MinWordLen < dict.MinDictWordLen || p.MinWordLen > dict.MaxDictWordLen {
		return false
	}
	for _, cell := range p.Cells {
		if !isValidCellValue(cell) {
			return false
		}
	}
	return true
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func areAdjacent(a, b CellCoord) bool {
	dr := absInt(a.Row - b.Row)
	dc := absInt(a.Col - b.Col)
	return dr <= 1 && dc <= 1 && (dr != 0 || dc != 0)
}

func normalizeBoardCell(raw string) (string, bool) {
	up := strings.ToUpper(strings.TrimSpace(raw))
	if isValidCellValue(up) {
		return up, true
	}
	return "", false
}

// SolveBoard runs a prefix-trie DFS over p and returns all unique valid dictionary words
// meeting p.MinWordLen, sorted by Score DESC, length DESC, and Word ASC.
func SolveBoard(p Puzzle) []SolvedWord {
	if !isValidPuzzle(p) {
		return nil
	}

	size := p.Size
	minLen := p.MinWordLen
	found := make(map[string][]CellCoord, 64)
	wordBuf := make([]byte, 0, dict.MaxDictWordLen)
	pathBuf := make([]CellCoord, 0, size*size)
	root := dict.Root()

	var dfs func(r, c int, node uint32, visited uint32)
	dfs = func(r, c int, node uint32, visited uint32) {
		idx := r*size + c
		cell := p.Cells[idx]
		if len(wordBuf)+len(cell) > dict.MaxDictWordLen {
			return
		}
		nextNode, ok := dict.StepString(node, cell)
		if !ok {
			return
		}

		prevWordLen := len(wordBuf)
		prevPathLen := len(pathBuf)
		wordBuf = append(wordBuf, cell...)
		pathBuf = append(pathBuf, CellCoord{Row: r, Col: c})
		nextVisited := visited | (uint32(1) << uint(idx))

		if len(wordBuf) >= minLen && dict.IsTerminal(nextNode) {
			w := string(wordBuf)
			if _, exists := found[w]; !exists {
				pathCopy := make([]CellCoord, len(pathBuf))
				copy(pathCopy, pathBuf)
				found[w] = pathCopy
			}
		}

		if len(wordBuf) < dict.MaxDictWordLen {
			for _, off := range neighborOffsets {
				nr := r + off[0]
				nc := c + off[1]
				if nr < 0 || nr >= size || nc < 0 || nc >= size {
					continue
				}
				nIdx := nr*size + nc
				if nextVisited&(uint32(1)<<uint(nIdx)) != 0 {
					continue
				}
				dfs(nr, nc, nextNode, nextVisited)
			}
		}

		wordBuf = wordBuf[:prevWordLen]
		pathBuf = pathBuf[:prevPathLen]
	}

	for r := range size {
		for c := range size {
			dfs(r, c, root, 0)
		}
	}

	results := make([]SolvedWord, 0, len(found))
	for w, path := range found {
		results = append(results, SolvedWord{
			Word:  w,
			Score: ScoreLength(len(w)),
			Path:  path,
		})
	}
	sort.Slice(results, func(i, j int) bool {
		if results[i].Score != results[j].Score {
			return results[i].Score > results[j].Score
		}
		if len(results[i].Word) != len(results[j].Word) {
			return len(results[i].Word) > len(results[j].Word)
		}
		return results[i].Word < results[j].Word
	})
	return results
}

// ValidatePath verifies that path forms a valid, non-repeating, 8-adjacent sequence on p
// expanding QU tiles cleanly, meeting p.MinWordLen, and forming a dictionary word.
func ValidatePath(p Puzzle, path []CellCoord) (string, int, error) {
	if !isValidPuzzle(p) {
		return "", 0, ErrInvalidPuzzle
	}
	if len(path) == 0 {
		return "", 0, ErrInvalidPath
	}

	var b strings.Builder
	b.Grow(len(path) + 2)
	var visited uint32

	for i, coord := range path {
		if coord.Row < 0 || coord.Row >= p.Size || coord.Col < 0 || coord.Col >= p.Size {
			return "", 0, ErrInvalidPath
		}
		idx := coord.Row*p.Size + coord.Col
		bit := uint32(1) << uint(idx)
		if visited&bit != 0 {
			return "", 0, ErrInvalidPath
		}
		if i > 0 && !areAdjacent(path[i-1], coord) {
			return "", 0, ErrInvalidPath
		}
		visited |= bit
		cell, ok := normalizeBoardCell(p.Cells[idx])
		if !ok {
			return "", 0, ErrInvalidPuzzle
		}
		b.WriteString(cell)
	}

	word := b.String()
	if len(word) < p.MinWordLen {
		return "", 0, ErrWordTooShort
	}
	if !dict.IsWord(word) {
		return "", 0, ErrNotInDictionary
	}
	return word, ScoreLength(len(word)), nil
}

// FindWordPath searches p for a valid non-repeating 8-adjacent path spelling word (with QU expansion).
func FindWordPath(p Puzzle, word string) ([]CellCoord, bool) {
	if !isValidPuzzle(p) {
		return nil, false
	}
	norm, ok := dict.NormalizeWord(word)
	if !ok || len(norm) == 0 {
		return nil, false
	}

	size := p.Size
	pathBuf := make([]CellCoord, 0, len(norm))

	var dfs func(r, c, pos int, visited uint32) bool
	dfs = func(r, c, pos int, visited uint32) bool {
		idx := r*size + c
		cell := p.Cells[idx]
		if !strings.HasPrefix(norm[pos:], cell) {
			return false
		}
		nextPos := pos + len(cell)
		nextVisited := visited | (uint32(1) << uint(idx))
		pathBuf = append(pathBuf, CellCoord{Row: r, Col: c})

		if nextPos == len(norm) {
			return true
		}

		for _, off := range neighborOffsets {
			nr := r + off[0]
			nc := c + off[1]
			if nr < 0 || nr >= size || nc < 0 || nc >= size {
				continue
			}
			nIdx := nr*size + nc
			if nextVisited&(uint32(1)<<uint(nIdx)) != 0 {
				continue
			}
			if dfs(nr, nc, nextPos, nextVisited) {
				return true
			}
		}

		pathBuf = pathBuf[:len(pathBuf)-1]
		return false
	}

	for r := range size {
		for c := range size {
			if dfs(r, c, 0, 0) {
				out := make([]CellCoord, len(pathBuf))
				copy(out, pathBuf)
				return out, true
			}
		}
	}
	return nil, false
}

// VerifySession authoritatively validates submitted words/paths against p, rejects invalid,
// off-board, too-short, or duplicate entries, and computes the exact score and word count.
func VerifySession(p Puzzle, submissions []WordSubmission) (VerifyResult, error) {
	if !isValidPuzzle(p) {
		return VerifyResult{}, ErrInvalidPuzzle
	}

	seen := make(map[string]struct{}, len(submissions))
	accepted := make([]ScoredWord, 0, len(submissions))
	totalScore := 0

	for idx, sub := range submissions {
		var word string
		var score int

		if len(sub.Path) > 0 {
			pathWord, pathScore, err := ValidatePath(p, sub.Path)
			if err != nil {
				return VerifyResult{}, fmt.Errorf("%w at submission %d", err, idx)
			}
			if strings.TrimSpace(sub.Word) != "" {
				norm, ok := dict.NormalizeWord(sub.Word)
				if !ok || norm != pathWord {
					return VerifyResult{}, fmt.Errorf("%w: word does not match path at submission %d", ErrInvalidSubmission, idx)
				}
			}
			word = pathWord
			score = pathScore
		} else {
			norm, ok := dict.NormalizeWord(sub.Word)
			if !ok {
				return VerifyResult{}, fmt.Errorf("%w at submission %d", ErrInvalidSubmission, idx)
			}
			if len(norm) < p.MinWordLen {
				return VerifyResult{}, fmt.Errorf("%w: %s", ErrWordTooShort, norm)
			}
			if !dict.IsWord(norm) {
				return VerifyResult{}, fmt.Errorf("%w: %s", ErrNotInDictionary, norm)
			}
			if _, found := FindWordPath(p, norm); !found {
				return VerifyResult{}, fmt.Errorf("%w: %s", ErrWordNotOnBoard, norm)
			}
			word = norm
			score = ScoreLength(len(norm))
		}

		if _, dup := seen[word]; dup {
			return VerifyResult{}, fmt.Errorf("%w: %s", ErrDuplicateWord, word)
		}
		seen[word] = struct{}{}
		accepted = append(accepted, ScoredWord{Word: word, Score: score})
		totalScore += score
	}

	return VerifyResult{
		Valid:         true,
		Score:         totalScore,
		WordsFound:    len(accepted),
		AcceptedWords: accepted,
	}, nil
}
