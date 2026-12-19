package nonograms

// ComputeClues derives standard run-length clues for each row and column of a size x size grid.
// An empty line produces the single clue [0].
func ComputeClues(grid []bool, size int) ([][]int, [][]int) {
	if size <= 0 || len(grid) != size*size {
		return nil, nil
	}

	rowClues := make([][]int, size)
	colClues := make([][]int, size)

	for r := range size {
		var runs []int
		cur := 0
		base := r * size
		for c := range size {
			if grid[base+c] {
				cur++
			} else if cur > 0 {
				runs = append(runs, cur)
				cur = 0
			}
		}
		if cur > 0 {
			runs = append(runs, cur)
		}
		if len(runs) == 0 {
			runs = []int{0}
		}
		rowClues[r] = runs
	}

	for c := range size {
		var runs []int
		cur := 0
		for r := range size {
			if grid[r*size+c] {
				cur++
			} else if cur > 0 {
				runs = append(runs, cur)
				cur = 0
			}
		}
		if cur > 0 {
			runs = append(runs, cur)
		}
		if len(runs) == 0 {
			runs = []int{0}
		}
		colClues[c] = runs
	}

	return rowClues, colClues
}

func slicesEqualInt(a, b []int) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// VerifySolution returns true iff grid is a valid size x size boolean board whose
// row and column run-length clues match rowClues and colClues exactly.
func VerifySolution(rowClues, colClues [][]int, grid []bool) bool {
	size := len(rowClues)
	if size <= 0 || len(colClues) != size || len(grid) != size*size {
		return false
	}

	gotRows, gotCols := ComputeClues(grid, size)
	if len(gotRows) != size || len(gotCols) != size {
		return false
	}
	for i := range size {
		if !slicesEqualInt(gotRows[i], rowClues[i]) {
			return false
		}
		if !slicesEqualInt(gotCols[i], colClues[i]) {
			return false
		}
	}
	return true
}

func normalizeClues(clues []int) ([]int, bool) {
	if len(clues) == 0 {
		return nil, false
	}
	if len(clues) == 1 && clues[0] == 0 {
		return nil, true
	}
	for _, v := range clues {
		if v <= 0 {
			return nil, false
		}
	}
	return clues, true
}

// propagateLine applies exact forward/backward DP constraint propagation over a single line.
// It marks cells forced CellFilled or CellEmpty and reports (changed, ok).
func propagateLine(line []CellState, rawClues []int) (bool, bool) {
	n := len(line)
	clues, valid := normalizeClues(rawClues)
	if !valid {
		return false, false
	}

	// Empty-line clue [0]: every cell must be CellEmpty.
	if len(clues) == 0 {
		changed := false
		for i := range n {
			if line[i] == CellFilled {
				return false, false
			}
			if line[i] == CellUnknown {
				line[i] = CellEmpty
				changed = true
			}
		}
		return changed, true
	}

	k := len(clues)

	// Prefix sums for O(1) range checks:
	// prefFilled[i] = count of CellFilled in line[0:i]
	// prefEmpty[i]  = count of CellEmpty in line[0:i]
	prefFilled := make([]int, n+1)
	prefEmpty := make([]int, n+1)
	for i := range n {
		prefFilled[i+1] = prefFilled[i]
		prefEmpty[i+1] = prefEmpty[i]
		switch line[i] {
		case CellFilled:
			prefFilled[i+1]++
		case CellEmpty:
			prefEmpty[i+1]++
		}
	}

	canFill := func(l, r int) bool {
		return prefEmpty[r]-prefEmpty[l] == 0
	}
	canEmpty := func(l, r int) bool {
		return prefFilled[r]-prefFilled[l] == 0
	}

	// fwd[j][i] = true iff first j clues fit in prefix line[0:i] ending with empty cell or start.
	// Using row-major flat bool slice: stride = n + 1.
	stride := n + 1
	fwd := make([]bool, (k+1)*stride)
	fwd[0] = true
	for i := 1; i <= n; i++ {
		if line[i-1] != CellFilled {
			fwd[i] = fwd[i-1]
		}
	}
	for j := 1; j <= k; j++ {
		runLen := clues[j-1]
		rowOff := j * stride
		prevOff := (j - 1) * stride
		for i := 1; i <= n; i++ {
			// Option 1: cell i-1 is empty.
			if line[i-1] != CellFilled && fwd[rowOff+i-1] {
				fwd[rowOff+i] = true
				continue
			}
			// Option 2: clue j-1 ends at index i-1 (occupying [i-runLen, i)).
			start := i - runLen
			if start < 0 || !canFill(start, i) {
				continue
			}
			if j == 1 {
				if canEmpty(0, start) {
					fwd[rowOff+i] = true
				}
			} else if start >= 1 && line[start-1] != CellFilled && fwd[prevOff+start-1] {
				fwd[rowOff+i] = true
			}
		}
	}

	if !fwd[k*stride+n] {
		return false, false
	}

	// bwd[j][i] = true iff clues[j:] fit in suffix line[i:n].
	bwd := make([]bool, (k+1)*stride)
	bwd[k*stride+n] = true
	for i := n - 1; i >= 0; i-- {
		if line[i] != CellFilled {
			bwd[k*stride+i] = bwd[k*stride+i+1]
		}
	}
	for j := k - 1; j >= 0; j-- {
		runLen := clues[j]
		rowOff := j * stride
		nextOff := (j + 1) * stride
		for i := n - 1; i >= 0; i-- {
			// Option 1: cell i is empty.
			if line[i] != CellFilled && bwd[rowOff+i+1] {
				bwd[rowOff+i] = true
				continue
			}
			// Option 2: clue j starts at index i (occupying [i, i+runLen)).
			end := i + runLen
			if end > n || !canFill(i, end) {
				continue
			}
			if j == k-1 {
				if canEmpty(end, n) {
					bwd[rowOff+i] = true
				}
			} else if end < n && line[end] != CellFilled && bwd[nextOff+end+1] {
				bwd[rowOff+i] = true
			}
		}
	}

	// Track which cells can be filled and which can be empty in at least one valid placement.
	// fillDiff marks ranges [start, end) that participate in valid clue placements.
	fillDiff := make([]int, n+1)
	mayBeEmpty := make([]bool, n)

	// Any valid empty transition at cell i:
	// - between clues (or before first / after last): fwd[j][i] && bwd[j][i+1]
	for j := 0; j <= k; j++ {
		off := j * stride
		for i := range n {
			if line[i] != CellFilled && fwd[off+i] && bwd[off+i+1] {
				mayBeEmpty[i] = true
			}
		}
	}

	// Any valid placement of clue j at [start, end):
	for j := range k {
		runLen := clues[j]
		prevOff := j * stride
		nextOff := (j + 1) * stride
		for start := 0; start+runLen <= n; start++ {
			end := start + runLen
			if !canFill(start, end) {
				continue
			}
			var leftOK bool
			if j == 0 {
				leftOK = canEmpty(0, start)
			} else {
				leftOK = start >= 1 && line[start-1] != CellFilled && fwd[prevOff+start-1]
			}
			if !leftOK {
				continue
			}
			var rightOK bool
			if j == k-1 {
				rightOK = canEmpty(end, n)
			} else {
				rightOK = end < n && line[end] != CellFilled && bwd[nextOff+end+1]
			}
			if !rightOK {
				continue
			}

			fillDiff[start]++
			fillDiff[end]--
			if j > 0 && start >= 1 {
				mayBeEmpty[start-1] = true
			}
			if j < k-1 && end < n {
				mayBeEmpty[end] = true
			}
		}
	}

	changed := false
	activeFills := 0
	for i := range n {
		activeFills += fillDiff[i]
		mayBeFilled := activeFills > 0
		switch {
		case mayBeFilled && !mayBeEmpty[i]:
			if line[i] == CellEmpty {
				return false, false
			}
			if line[i] == CellUnknown {
				line[i] = CellFilled
				changed = true
			}
		case !mayBeFilled && mayBeEmpty[i]:
			if line[i] == CellFilled {
				return false, false
			}
			if line[i] == CellUnknown {
				line[i] = CellEmpty
				changed = true
			}
		case !mayBeFilled && !mayBeEmpty[i]:
			return false, false
		}
	}

	return changed, true
}

// SolveLineLogic runs iterative constraint propagation across rows and columns until convergence.
// It returns (solution, true) iff the puzzle is 100% uniquely solvable via pure line logic (zero guessing).
func SolveLineLogic(rowClues, colClues [][]int) ([]bool, bool) {
	size := len(rowClues)
	if size <= 0 || len(colClues) != size {
		return nil, false
	}

	board := make([]CellState, size*size)
	lineBuf := make([]CellState, size)

	for {
		anyChanged := false

		// Propagate rows.
		for r := range size {
			base := r * size
			copy(lineBuf, board[base:base+size])
			changed, ok := propagateLine(lineBuf, rowClues[r])
			if !ok {
				return nil, false
			}
			if changed {
				copy(board[base:base+size], lineBuf)
				anyChanged = true
			}
		}

		// Propagate columns.
		for c := range size {
			for r := range size {
				lineBuf[r] = board[r*size+c]
			}
			changed, ok := propagateLine(lineBuf, colClues[c])
			if !ok {
				return nil, false
			}
			if changed {
				for r := range size {
					board[r*size+c] = lineBuf[r]
				}
				anyChanged = true
			}
		}

		if !anyChanged {
			break
		}
	}

	solution := make([]bool, size*size)
	for i, cell := range board {
		if cell == CellUnknown {
			return nil, false
		}
		solution[i] = cell == CellFilled
	}

	if !VerifySolution(rowClues, colClues, solution) {
		return nil, false
	}
	return solution, true
}

// EvaluateLineClues returns a boolean slice indicating which clue indices in clues
// are confidently satisfied by line, supporting automatic clue-dimming in the UI.
func EvaluateLineClues(line []CellState, clues []int) []bool {
	out := make([]bool, len(clues))
	norm, valid := normalizeClues(clues)
	if !valid {
		return out
	}

	// Empty line clue [0]: satisfied when all cells are explicitly marked empty (or line has 0 unknowns and 0 fills).
	if len(norm) == 0 {
		allEmpty := true
		for _, cell := range line {
			if cell != CellEmpty {
				allEmpty = false
				break
			}
		}
		if len(out) > 0 && allEmpty {
			out[0] = true
		}
		return out
	}

	// If filled runs across the whole line already match clues exactly, dim all clues.
	var wholeRuns []int
	cur := 0
	for _, cell := range line {
		if cell == CellFilled {
			cur++
		} else if cur > 0 {
			wholeRuns = append(wholeRuns, cur)
			cur = 0
		}
	}
	if cur > 0 {
		wholeRuns = append(wholeRuns, cur)
	}
	if slicesEqualInt(wholeRuns, norm) {
		for i := range out {
			out[i] = true
		}
		return out
	}

	// Left-anchored scan: stop at the first CellUnknown or mismatched run.
	leftIdx := 0
	run := 0
	for _, cell := range line {
		if cell == CellUnknown {
			break
		}
		if cell == CellFilled {
			run++
			continue
		}
		if run > 0 {
			if leftIdx < len(norm) && run == norm[leftIdx] {
				out[leftIdx] = true
				leftIdx++
				run = 0
			} else {
				break
			}
		}
	}
	if run > 0 && leftIdx < len(norm) && run == norm[leftIdx] {
		out[leftIdx] = true
		leftIdx++
	}

	// Right-anchored scan: stop at the first CellUnknown, mismatched run, or already-matched left clue.
	rightIdx := len(norm) - 1
	run = 0
	for i := len(line) - 1; i >= 0; i-- {
		cell := line[i]
		if cell == CellUnknown {
			break
		}
		if cell == CellFilled {
			run++
			continue
		}
		if run > 0 {
			if rightIdx >= leftIdx && run == norm[rightIdx] {
				out[rightIdx] = true
				rightIdx--
				run = 0
			} else {
				break
			}
		}
	}
	if run > 0 && rightIdx >= leftIdx && run == norm[rightIdx] {
		out[rightIdx] = true
	}

	return out
}
