package clearings

const (
	cellUnknown uint8 = 0
	cellSafe    uint8 = 1
	cellMine    uint8 = 2
)

type constraint struct {
	cells []int
	rem   int
}

func validDimensions(rows, cols int, mines []bool) bool {
	return rows > 0 && cols > 0 && len(mines) == rows*cols
}

func forEachNeighbor(rows, cols, idx int, fn func(nIdx int)) {
	r := idx / cols
	c := idx % cols
	rMin := max(0, r-1)
	rMax := min(rows-1, r+1)
	cMin := max(0, c-1)
	cMax := min(cols-1, c+1)
	for nr := rMin; nr <= rMax; nr++ {
		base := nr * cols
		for nc := cMin; nc <= cMax; nc++ {
			nIdx := base + nc
			if nIdx != idx {
				fn(nIdx)
			}
		}
	}
}

// AdjacentCounts computes the 0-8 adjacent mine count for every cell in a rows x cols board.
// It returns nil if dimensions or mines length are invalid.
func AdjacentCounts(rows, cols int, mines []bool) []int {
	if !validDimensions(rows, cols, mines) {
		return nil
	}
	total := rows * cols
	counts := make([]int, total)
	for idx := range total {
		if mines[idx] {
			forEachNeighbor(rows, cols, idx, func(nIdx int) {
				counts[nIdx]++
			})
		}
	}
	return counts
}

// IsSolvableNoGuess reports whether a board is 100% deterministically solvable starting
// from (startRow, startCol) without ever guessing. It applies:
//  1. Single-cell trivial rules (all remaining neighbors safe or mines).
//  2. Coupled subset and overlap constraint elimination (A \ B vs B \ A).
//  3. Global remaining mine-count endgame checks (global + single constraint).
func IsSolvableNoGuess(rows, cols int, mines []bool, startRow, startCol int) bool {
	if !validDimensions(rows, cols, mines) {
		return false
	}
	if startRow < 0 || startRow >= rows || startCol < 0 || startCol >= cols {
		return false
	}
	startIdx := startRow*cols + startCol
	if mines[startIdx] {
		return false
	}

	total := rows * cols
	totalMines := 0
	for _, m := range mines {
		if m {
			totalMines++
		}
	}
	totalSafe := total - totalMines
	counts := AdjacentCounts(rows, cols, mines)

	state := make([]uint8, total)
	queue := make([]int, 0, total)
	revealedCount := 0
	flaggedCount := 0

	markSafe := func(idx int) bool {
		if state[idx] != cellUnknown {
			return false
		}
		state[idx] = cellSafe
		revealedCount++
		if counts[idx] == 0 {
			queue = append(queue, idx)
		}
		return true
	}
	markMine := func(idx int) bool {
		if state[idx] != cellUnknown {
			return false
		}
		state[idx] = cellMine
		flaggedCount++
		return true
	}
	flushZeroQueue := func() {
		for head := 0; head < len(queue); head++ {
			cur := queue[head]
			forEachNeighbor(rows, cols, cur, func(nIdx int) {
				markSafe(nIdx)
			})
		}
		queue = queue[:0]
	}

	markSafe(startIdx)
	flushZeroQueue()

	// Scratch buffers reused across deduction rounds.
	frontier := make([]constraint, 0, total)
	onlyA := make([]int, 0, 8)
	onlyB := make([]int, 0, 8)
	inB := make([]bool, total)
	inA := make([]bool, total)

	for revealedCount < totalSafe {
		progress := false

		// Pass 1: single-cell trivial deductions + collect active frontier constraints.
		frontier = frontier[:0]
		for idx := range total {
			if state[idx] != cellSafe || counts[idx] == 0 {
				continue
			}
			var unknowns []int
			knownMines := 0
			forEachNeighbor(rows, cols, idx, func(nIdx int) {
				switch state[nIdx] {
				case cellMine:
					knownMines++
				case cellUnknown:
					unknowns = append(unknowns, nIdx)
				}
			})
			if len(unknowns) == 0 {
				continue
			}
			rem := counts[idx] - knownMines
			if rem < 0 || rem > len(unknowns) {
				return false
			}
			if rem == 0 {
				for _, u := range unknowns {
					if markSafe(u) {
						progress = true
					}
				}
				continue
			}
			if rem == len(unknowns) {
				for _, u := range unknowns {
					if markMine(u) {
						progress = true
					}
				}
				continue
			}
			frontier = append(frontier, constraint{cells: unknowns, rem: rem})
		}

		if progress {
			flushZeroQueue()
			continue
		}

		// Pass 2: coupled subset / overlap constraint elimination across frontier pairs.
		for i := range len(frontier) {
			a := frontier[i]
			for _, c := range a.cells {
				inA[c] = true
			}
			for j := i + 1; j < len(frontier); j++ {
				b := frontier[j]
				shared := 0
				for _, c := range b.cells {
					inB[c] = true
					if inA[c] {
						shared++
					}
				}
				if shared > 0 {
					onlyA = onlyA[:0]
					onlyB = onlyB[:0]
					for _, c := range a.cells {
						if !inB[c] {
							onlyA = append(onlyA, c)
						}
					}
					for _, c := range b.cells {
						if !inA[c] {
							onlyB = append(onlyB, c)
						}
					}
					diff := a.rem - b.rem
					if len(onlyA) > 0 && diff == len(onlyA) {
						for _, c := range onlyA {
							if markMine(c) {
								progress = true
							}
						}
						for _, c := range onlyB {
							if markSafe(c) {
								progress = true
							}
						}
					} else if len(onlyB) > 0 && -diff == len(onlyB) {
						for _, c := range onlyB {
							if markMine(c) {
								progress = true
							}
						}
						for _, c := range onlyA {
							if markSafe(c) {
								progress = true
							}
						}
					}
				}
				for _, c := range b.cells {
					inB[c] = false
				}
			}
			for _, c := range a.cells {
				inA[c] = false
			}
		}

		if progress {
			flushZeroQueue()
			continue
		}

		// Pass 3: global remaining mine-count endgame rules.
		unmarked := total - revealedCount - flaggedCount
		remMines := totalMines - flaggedCount
		switch remMines {
		case 0:
			for idx := range total {
				if markSafe(idx) {
					progress = true
				}
			}
		case unmarked:
			for idx := range total {
				if markMine(idx) {
					progress = true
				}
			}
		default:
			for _, con := range frontier {
				outside := unmarked - len(con.cells)
				if outside <= 0 {
					continue
				}
				outsideMines := remMines - con.rem
				if outsideMines != 0 && outsideMines != outside {
					continue
				}
				for _, c := range con.cells {
					inA[c] = true
				}
				for idx := range total {
					if state[idx] == cellUnknown && !inA[idx] {
						if outsideMines == 0 {
							if markSafe(idx) {
								progress = true
							}
						} else if markMine(idx) {
							progress = true
						}
					}
				}
				for _, c := range con.cells {
					inA[c] = false
				}
				if progress {
					break
				}
			}
		}

		if !progress {
			return false
		}
		flushZeroQueue()
	}

	return revealedCount == totalSafe
}

func countRevealedSafe(mines, revealed []bool) int {
	safe := 0
	for i := range len(mines) {
		if !mines[i] && revealed[i] {
			safe++
		}
	}
	return safe
}

func totalSafeCells(mines []bool) int {
	safe := 0
	for _, m := range mines {
		if !m {
			safe++
		}
	}
	return safe
}

// FloodReveal reveals (row, col) and flood-fills contiguous zero-count regions without mutating input slices.
func FloodReveal(puzzle Puzzle, revealed, flagged []bool, row, col int) (RevealResult, error) {
	total := puzzle.Rows * puzzle.Cols
	if !validDimensions(puzzle.Rows, puzzle.Cols, puzzle.Mines) || len(revealed) != total || len(flagged) != total {
		return RevealResult{}, ErrInvalidBoard
	}
	if row < 0 || row >= puzzle.Rows || col < 0 || col >= puzzle.Cols {
		return RevealResult{}, ErrOutOfBounds
	}
	startIdx := row*puzzle.Cols + col
	if revealed[startIdx] || flagged[startIdx] {
		return RevealResult{
			NewlyRevealed: []int{},
			Won:           countRevealedSafe(puzzle.Mines, revealed) == totalSafeCells(puzzle.Mines),
		}, nil
	}
	if puzzle.Mines[startIdx] {
		return RevealResult{
			HitMine:       true,
			MineIndex:     startIdx,
			NewlyRevealed: []int{startIdx},
			Won:           false,
		}, nil
	}

	counts := AdjacentCounts(puzzle.Rows, puzzle.Cols, puzzle.Mines)
	seen := append([]bool(nil), revealed...)
	newly := make([]int, 0, 16)
	queue := []int{startIdx}
	seen[startIdx] = true

	for head := 0; head < len(queue); head++ {
		cur := queue[head]
		newly = append(newly, cur)
		if counts[cur] != 0 {
			continue
		}
		forEachNeighbor(puzzle.Rows, puzzle.Cols, cur, func(nIdx int) {
			if !seen[nIdx] && !flagged[nIdx] && !puzzle.Mines[nIdx] {
				seen[nIdx] = true
				queue = append(queue, nIdx)
			}
		})
	}

	won := countRevealedSafe(puzzle.Mines, seen) == totalSafeCells(puzzle.Mines)
	return RevealResult{
		NewlyRevealed: newly,
		Won:           won,
	}, nil
}

// ChordReveal reveals all unflagged neighbors of a revealed numbered tile when its flagged
// neighbor count equals its clue number. It does not mutate input slices.
func ChordReveal(puzzle Puzzle, revealed, flagged []bool, row, col int) (RevealResult, error) {
	total := puzzle.Rows * puzzle.Cols
	if !validDimensions(puzzle.Rows, puzzle.Cols, puzzle.Mines) || len(revealed) != total || len(flagged) != total {
		return RevealResult{}, ErrInvalidBoard
	}
	if row < 0 || row >= puzzle.Rows || col < 0 || col >= puzzle.Cols {
		return RevealResult{}, ErrOutOfBounds
	}
	idx := row*puzzle.Cols + col
	if !revealed[idx] {
		return RevealResult{NewlyRevealed: []int{}}, nil
	}

	counts := AdjacentCounts(puzzle.Rows, puzzle.Cols, puzzle.Mines)
	clue := counts[idx]
	if clue == 0 {
		return RevealResult{NewlyRevealed: []int{}}, nil
	}

	flaggedNeighbors := 0
	var unflagged []int
	forEachNeighbor(puzzle.Rows, puzzle.Cols, idx, func(nIdx int) {
		if flagged[nIdx] {
			flaggedNeighbors++
		} else if !revealed[nIdx] {
			unflagged = append(unflagged, nIdx)
		}
	})
	if flaggedNeighbors != clue || len(unflagged) == 0 {
		return RevealResult{
			NewlyRevealed: []int{},
			Won:           countRevealedSafe(puzzle.Mines, revealed) == totalSafeCells(puzzle.Mines),
		}, nil
	}

	// Check if a misplaced flag exposes a mine.
	for _, nIdx := range unflagged {
		if puzzle.Mines[nIdx] {
			return RevealResult{
				HitMine:       true,
				MineIndex:     nIdx,
				NewlyRevealed: []int{nIdx},
				Won:           false,
			}, nil
		}
	}

	seen := append([]bool(nil), revealed...)
	newly := make([]int, 0, len(unflagged))
	queue := make([]int, 0, len(unflagged))
	for _, nIdx := range unflagged {
		if !seen[nIdx] {
			seen[nIdx] = true
			queue = append(queue, nIdx)
		}
	}
	for head := 0; head < len(queue); head++ {
		cur := queue[head]
		newly = append(newly, cur)
		if counts[cur] != 0 {
			continue
		}
		forEachNeighbor(puzzle.Rows, puzzle.Cols, cur, func(nIdx int) {
			if !seen[nIdx] && !flagged[nIdx] && !puzzle.Mines[nIdx] {
				seen[nIdx] = true
				queue = append(queue, nIdx)
			}
		})
	}

	won := countRevealedSafe(puzzle.Mines, seen) == totalSafeCells(puzzle.Mines)
	return RevealResult{
		NewlyRevealed: newly,
		Won:           won,
	}, nil
}

// VerifySession returns true iff revealed contains every safe cell and zero mined cells.
func VerifySession(puzzle Puzzle, revealed []bool) bool {
	total := puzzle.Rows * puzzle.Cols
	if !validDimensions(puzzle.Rows, puzzle.Cols, puzzle.Mines) || len(revealed) != total {
		return false
	}
	for i := range total {
		if revealed[i] != !puzzle.Mines[i] {
			return false
		}
	}
	return true
}
