package crowns

import "sort"

func isValidRegionsBoard(size int, regions []int) bool {
	if size <= 0 || len(regions) != size*size {
		return false
	}
	seen := make([]bool, size)
	for _, rid := range regions {
		if rid < 0 || rid >= size {
			return false
		}
		seen[rid] = true
	}
	for _, ok := range seen {
		if !ok {
			return false
		}
	}
	return true
}

// IsRegionContiguous reports whether all cells belonging to regionID form a single
// non-empty 4-connected component.
func IsRegionContiguous(size int, regions []int, regionID int) bool {
	if size <= 0 || len(regions) != size*size || regionID < 0 || regionID >= size {
		return false
	}
	total := 0
	start := -1
	for i, r := range regions {
		if r == regionID {
			if start == -1 {
				start = i
			}
			total++
		}
	}
	if total == 0 {
		return false
	}
	visited := make([]bool, size*size)
	queue := make([]int, 0, total)
	queue = append(queue, start)
	visited[start] = true
	reached := 0
	dirs := [4][2]int{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}
	for len(queue) > 0 {
		cur := queue[0]
		queue = queue[1:]
		reached++
		r, c := cur/size, cur%size
		for _, d := range dirs {
			nr, nc := r+d[0], c+d[1]
			if nr < 0 || nr >= size || nc < 0 || nc >= size {
				continue
			}
			ni := nr*size + nc
			if !visited[ni] && regions[ni] == regionID {
				visited[ni] = true
				queue = append(queue, ni)
			}
		}
	}
	return reached == total
}

// CountSolutions counts valid Crowns solutions for (size, regions) stopping once limit is reached.
// Uses MRV (smallest remaining candidate region) backtracking over regions while eliminating
// row, column, and 8-adjacent cells on each placement.
func CountSolutions(size int, regions []int, limit int) int {
	if limit <= 0 || !isValidRegionsBoard(size, regions) {
		return 0
	}
	count, _ := solveRegions(size, regions, limit, nil)
	return count
}

// solveWithSecond returns the solution count capped at 2 and, if count == 2, a solution distinct
// from canonical (or the first distinct solution encountered).
func solveWithSecond(size int, regions []int, canonical []int) (int, []int) {
	if !isValidRegionsBoard(size, regions) {
		return 0, nil
	}
	return solveRegions(size, regions, 2, canonical)
}

func solveRegions(size int, regions []int, limit int, canonical []int) (int, []int) {
	regionCells := make([][]int, size)
	for i, rid := range regions {
		regionCells[rid] = append(regionCells[rid], i)
	}

	rowUsed := make([]bool, size)
	colUsed := make([]bool, size)
	regionUsed := make([]bool, size)
	attackCount := make([]int, size*size)
	placement := make([]int, size) // placement[row] = col
	for i := range placement {
		placement[i] = -1
	}

	count := 0
	var alt []int

	var dfs func(placed int)
	dfs = func(placed int) {
		if count >= limit {
			return
		}
		if placed == size {
			count++
			if canonical != nil && alt == nil {
				diff := false
				for r := 0; r < size; r++ {
					if placement[r] != canonical[r] {
						diff = true
						break
					}
				}
				if diff {
					alt = append([]int(nil), placement...)
				}
			}
			return
		}

		// Pick the unplaced region with the fewest currently legal cells (MRV).
		bestRegion := -1
		bestCount := size*size + 1
		for rid := 0; rid < size; rid++ {
			if regionUsed[rid] {
				continue
			}
			legal := 0
			for _, idx := range regionCells[rid] {
				r, c := idx/size, idx%size
				if !rowUsed[r] && !colUsed[c] && attackCount[idx] == 0 {
					legal++
				}
			}
			if legal == 0 {
				return
			}
			if legal < bestCount {
				bestCount = legal
				bestRegion = rid
				if legal == 1 {
					break
				}
			}
		}

		regionUsed[bestRegion] = true
		for _, idx := range regionCells[bestRegion] {
			r, c := idx/size, idx%size
			if rowUsed[r] || colUsed[c] || attackCount[idx] > 0 {
				continue
			}
			rowUsed[r] = true
			colUsed[c] = true
			placement[r] = c
			for dr := -1; dr <= 1; dr++ {
				for dc := -1; dc <= 1; dc++ {
					nr, nc := r+dr, c+dc
					if nr >= 0 && nr < size && nc >= 0 && nc < size {
						attackCount[nr*size+nc]++
					}
				}
			}

			dfs(placed + 1)

			for dr := -1; dr <= 1; dr++ {
				for dc := -1; dc <= 1; dc++ {
					nr, nc := r+dr, c+dc
					if nr >= 0 && nr < size && nc >= 0 && nc < size {
						attackCount[nr*size+nc]--
					}
				}
			}
			placement[r] = -1
			rowUsed[r] = false
			colUsed[c] = false

			if count >= limit {
				break
			}
		}
		regionUsed[bestRegion] = false
	}

	dfs(0)
	return count, alt
}

// FindConflicts returns sorted unique cell indices of any placed crowns that violate
// row, column, region, or 8-directional non-adjacency rules.
func FindConflicts(size int, regions []int, crowns []bool) []int {
	if size <= 0 || len(regions) != size*size || len(crowns) != size*size {
		return nil
	}
	var placed []int
	for i, c := range crowns {
		if c {
			placed = append(placed, i)
		}
	}
	if len(placed) <= 1 {
		return nil
	}

	conflictSet := make(map[int]struct{})
	for i := 0; i < len(placed); i++ {
		a := placed[i]
		ar, ac := a/size, a%size
		areg := regions[a]
		for j := i + 1; j < len(placed); j++ {
			b := placed[j]
			br, bc := b/size, b%size
			breg := regions[b]
			dr := ar - br
			if dr < 0 {
				dr = -dr
			}
			dc := ac - bc
			if dc < 0 {
				dc = -dc
			}
			if ar == br || ac == bc || areg == breg || (dr <= 1 && dc <= 1) {
				conflictSet[a] = struct{}{}
				conflictSet[b] = struct{}{}
			}
		}
	}

	if len(conflictSet) == 0 {
		return nil
	}
	out := make([]int, 0, len(conflictSet))
	for idx := range conflictSet {
		out = append(out, idx)
	}
	sort.Ints(out)
	return out
}

// VerifySolution returns true strictly when crowns contains exactly size crowns with zero
// conflicts and one crown in every row, column, and region.
func VerifySolution(size int, regions []int, crowns []bool) bool {
	if !isValidRegionsBoard(size, regions) || len(crowns) != size*size {
		return false
	}
	rowSeen := make([]bool, size)
	colSeen := make([]bool, size)
	regSeen := make([]bool, size)
	count := 0
	for i, hasCrown := range crowns {
		if !hasCrown {
			continue
		}
		count++
		r, c := i/size, i%size
		rid := regions[i]
		if rowSeen[r] || colSeen[c] || regSeen[rid] {
			return false
		}
		rowSeen[r] = true
		colSeen[c] = true
		regSeen[rid] = true
	}
	if count != size {
		return false
	}
	return len(FindConflicts(size, regions, crowns)) == 0
}
