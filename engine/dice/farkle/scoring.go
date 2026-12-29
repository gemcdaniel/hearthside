package farkle

func countFaces(dice []int) [7]int {
	var counts [7]int
	for _, d := range dice {
		if d >= 1 && d <= 6 {
			counts[d]++
		}
	}
	return counts
}

// EvaluateSelection computes the exact Farkle score for faces.
// Returns (0, false) if empty or if ANY selected die does not contribute to a valid combo.
func EvaluateSelection(faces []int) (int, bool) {
	n := len(faces)
	if n == 0 || n > 6 {
		return 0, false
	}
	for _, f := range faces {
		if f < 1 || f > 6 {
			return 0, false
		}
	}
	counts := countFaces(faces)

	// 6-die special combos.
	if n == 6 {
		isStraight := true
		for f := 1; f <= 6; f++ {
			if counts[f] != 1 {
				isStraight = false
				break
			}
		}
		if isStraight {
			return 1500, true
		}

		triplets := 0
		pairs := 0
		for f := 1; f <= 6; f++ {
			switch counts[f] {
			case 6:
				return 3000, true
			case 3:
				triplets++
			case 2:
				pairs++
			case 4:
				pairs += 2
			}
		}
		if triplets == 2 {
			return 2500, true
		}
		if pairs == 3 {
			return 1500, true
		}
	}

	score := 0
	for f := 1; f <= 6; f++ {
		c := counts[f]
		if c == 0 {
			continue
		}
		switch c {
		case 6:
			score += 3000
		case 5:
			score += 2000
		case 4:
			score += 1000
		case 3:
			if f == 1 {
				score += 1000
			} else {
				score += f * 100
			}
		case 2:
			switch f {
			case 1:
				score += 200
			case 5:
				score += 100
			default:
				return 0, false
			}
		case 1:
			switch f {
			case 1:
				score += 100
			case 5:
				score += 50
			default:
				return 0, false
			}
		}
	}
	if score <= 0 {
		return 0, false
	}
	return score, true
}

// ScoringEligibleMask marks every die index in dice that participates in at least one valid scoring combo.
func ScoringEligibleMask(dice []int) []bool {
	n := len(dice)
	mask := make([]bool, n)
	if n == 0 {
		return mask
	}
	// If all dice together form a 6-die combo (straight, 3 pairs, 2 triplets, 6-kind), all are eligible.
	if n == 6 {
		if _, ok := EvaluateSelection(dice); ok {
			for i := range mask {
				mask[i] = true
			}
			return mask
		}
	}
	counts := countFaces(dice)
	for i, f := range dice {
		if f < 1 || f > 6 {
			continue
		}
		if f == 1 || f == 5 || counts[f] >= 3 {
			mask[i] = true
		}
	}
	return mask
}

// HasScoringCombo reports whether dice contains any legal Farkle scoring combination.
func HasScoringCombo(dice []int) bool {
	mask := ScoringEligibleMask(dice)
	for _, ok := range mask {
		if ok {
			return true
		}
	}
	return false
}
