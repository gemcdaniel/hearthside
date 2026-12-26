package ginrummy

import (
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// HandEval holds an optimal disjoint meld partition and remaining deadwood for a hand.
type HandEval struct {
	Melds          [][]cards.Card `json:"melds"`
	Deadwood       []cards.Card   `json:"deadwood"`
	DeadwoodPoints int            `json:"deadwoodPoints"`
}

// AceLowRank converts a card rank to Gin Rummy's Ace-low ordering (A=1, 2..13).
func AceLowRank(c cards.Card) int {
	if c.Rank == cards.Ace {
		return 1
	}
	return int(c.Rank)
}

// DeadwoodValue returns a card's Gin Rummy deadwood penalty value (A=1, 2..10=face, J/Q/K=10).
func DeadwoodValue(c cards.Card) int {
	r := AceLowRank(c)
	if r > 10 {
		return 10
	}
	return r
}

type meldCandidate struct {
	mask    uint16
	indices []int
}

// EvaluateHand finds the exact disjoint meld partition minimizing total deadwood points.
func EvaluateHand(hand []cards.Card) HandEval {
	n := len(hand)
	if n == 0 {
		return HandEval{Melds: [][]cards.Card{}, Deadwood: []cards.Card{}}
	}

	sorted := cloneCards(hand)
	sortHandAceLow(sorted)

	totalDW := 0
	dwVals := make([]int, n)
	for i, c := range sorted {
		v := DeadwoodValue(c)
		dwVals[i] = v
		totalDW += v
	}

	cands := buildMeldCandidates(sorted)
	if len(cands) == 0 {
		return HandEval{
			Melds:          [][]cards.Card{},
			Deadwood:       sorted,
			DeadwoodPoints: totalDW,
		}
	}

	// Precompute candidate point savings.
	savings := make([]int, len(cands))
	for i, cand := range cands {
		sum := 0
		for _, idx := range cand.indices {
			sum += dwVals[idx]
		}
		savings[i] = sum
	}

	bestSaving := -1
	var bestChoice []int
	var current []int

	var dfs func(start int, usedMask uint16, curSaving int)
	dfs = func(start int, usedMask uint16, curSaving int) {
		if curSaving > bestSaving {
			bestSaving = curSaving
			bestChoice = make([]int, len(current))
			copy(bestChoice, current)
		}
		for i := start; i < len(cands); i++ {
			if cands[i].mask&usedMask != 0 {
				continue
			}
			current = append(current, i)
			dfs(i+1, usedMask|cands[i].mask, curSaving+savings[i])
			current = current[:len(current)-1]
		}
	}
	dfs(0, 0, 0)

	used := make([]bool, n)
	melds := make([][]cards.Card, 0, len(bestChoice))
	for _, ci := range bestChoice {
		m := make([]cards.Card, 0, len(cands[ci].indices))
		for _, idx := range cands[ci].indices {
			used[idx] = true
			m = append(m, sorted[idx])
		}
		melds = append(melds, m)
	}

	deadwood := make([]cards.Card, 0, n)
	dwPoints := 0
	for i, c := range sorted {
		if !used[i] {
			deadwood = append(deadwood, c)
			dwPoints += dwVals[i]
		}
	}

	return HandEval{
		Melds:          melds,
		Deadwood:       deadwood,
		DeadwoodPoints: dwPoints,
	}
}

func buildMeldCandidates(sorted []cards.Card) []meldCandidate {
	var cands []meldCandidate

	// Sets: 3 or 4 cards of the same Ace-low rank.
	byRank := make(map[int][]int)
	for i, c := range sorted {
		r := AceLowRank(c)
		byRank[r] = append(byRank[r], i)
	}
	for r := 1; r <= 13; r++ {
		idxs := byRank[r]
		if len(idxs) >= 3 {
			if len(idxs) == 3 {
				cands = append(cands, makeCandidate(idxs))
			} else {
				// 4-of-a-kind: full 4-card set and all 4 three-card subsets.
				cands = append(cands, makeCandidate(idxs))
				for skip := range idxs {
					sub := make([]int, 0, 3)
					for j, idx := range idxs {
						if j != skip {
							sub = append(sub, idx)
						}
					}
					cands = append(cands, makeCandidate(sub))
				}
			}
		}
	}

	// Runs: 3+ consecutive Ace-low ranks of the same suit (A-2-3 valid, Q-K-A invalid).
	bySuit := make(map[cards.Suit][]int)
	for i, c := range sorted {
		bySuit[c.Suit] = append(bySuit[c.Suit], i)
	}
	for _, suit := range []cards.Suit{cards.Clubs, cards.Diamonds, cards.Hearts, cards.Spades} {
		idxs := bySuit[suit]
		if len(idxs) < 3 {
			continue
		}
		sort.Slice(idxs, func(i, j int) bool {
			return AceLowRank(sorted[idxs[i]]) < AceLowRank(sorted[idxs[j]])
		})
		for start := 0; start < len(idxs); start++ {
			run := []int{idxs[start]}
			prevRank := AceLowRank(sorted[idxs[start]])
			for next := start + 1; next < len(idxs); next++ {
				r := AceLowRank(sorted[idxs[next]])
				if r == prevRank+1 {
					run = append(run, idxs[next])
					prevRank = r
					if len(run) >= 3 {
						cp := make([]int, len(run))
						copy(cp, run)
						cands = append(cands, makeCandidate(cp))
					}
				} else if r > prevRank+1 {
					break
				}
			}
		}
	}

	return cands
}

func makeCandidate(indices []int) meldCandidate {
	var mask uint16
	for _, idx := range indices {
		mask |= 1 << uint(idx)
	}
	return meldCandidate{mask: mask, indices: indices}
}

// BestKnockDiscard evaluates Big Gin (all 11 cards melded) and every legal post-discard
// hand to find legal knock/Gin options.
func BestKnockDiscard(hand []cards.Card, forbidden *cards.Card) (bestDiscard *cards.Card, bestEval HandEval, canKnock, isGin, isBigGin bool) {
	if len(hand) == 11 {
		full := EvaluateHand(hand)
		if full.DeadwoodPoints == 0 {
			return nil, full, true, true, true
		}
	}

	bestEval = HandEval{DeadwoodPoints: 999}
	for i, c := range hand {
		if forbidden != nil && c == *forbidden {
			continue
		}
		rem := make([]cards.Card, 0, len(hand)-1)
		rem = append(rem, hand[:i]...)
		rem = append(rem, hand[i+1:]...)
		ev := EvaluateHand(rem)
		if ev.DeadwoodPoints < bestEval.DeadwoodPoints {
			cardCopy := c
			bestDiscard = &cardCopy
			bestEval = ev
		}
	}

	if bestDiscard != nil && bestEval.DeadwoodPoints <= 10 {
		canKnock = true
		isGin = bestEval.DeadwoodPoints == 0
	}
	return bestDiscard, bestEval, canKnock, isGin, false
}

// ApplyLayoffs finds the exact subset of defender deadwood cards that can be laid off
// onto knockerMelds (including chained run extensions) to maximize laid-off deadwood points.
func ApplyLayoffs(knockerMelds [][]cards.Card, defenderDeadwood []cards.Card) (updatedMelds [][]cards.Card, remainingDeadwood []cards.Card, laidOff []cards.Card) {
	bestMelds := make([][]cards.Card, len(knockerMelds))
	for i, m := range knockerMelds {
		bestMelds[i] = cloneCards(m)
	}
	bestRemaining := cloneCards(defenderDeadwood)
	bestLaidOff := []cards.Card{}
	bestPts := 0

	if len(knockerMelds) == 0 || len(defenderDeadwood) == 0 {
		return bestMelds, bestRemaining, bestLaidOff
	}

	workMelds := make([][]cards.Card, len(knockerMelds))
	for i, m := range knockerMelds {
		workMelds[i] = cloneCards(m)
	}
	used := make([]bool, len(defenderDeadwood))
	curLaid := make([]cards.Card, 0, len(defenderDeadwood))
	visited := make(map[string]bool)

	var stateKey = func() string {
		// Key uniquely identifies which deadwood cards are used and each meld's sorted length/bounds.
		buf := make([]byte, 0, len(defenderDeadwood)+len(workMelds)*4)
		for _, u := range used {
			if u {
				buf = append(buf, '1')
			} else {
				buf = append(buf, '0')
			}
		}
		for _, m := range workMelds {
			buf = append(buf, '|')
			if isSetMeld(m) {
				buf = append(buf, byte('S'), byte(len(m)), byte(AceLowRank(m[0])))
			} else {
				minR, maxR := AceLowRank(m[0]), AceLowRank(m[0])
				for _, mc := range m[1:] {
					r := AceLowRank(mc)
					if r < minR {
						minR = r
					}
					if r > maxR {
						maxR = r
					}
				}
				buf = append(buf, byte('R'), byte(m[0].Suit[0]), byte(minR), byte(maxR))
			}
		}
		return string(buf)
	}

	var dfs func(curPts int)
	dfs = func(curPts int) {
		key := stateKey()
		if visited[key] {
			return
		}
		visited[key] = true

		if curPts > bestPts || (curPts == bestPts && len(curLaid) > len(bestLaidOff)) {
			bestPts = curPts
			bestMelds = make([][]cards.Card, len(workMelds))
			for i, m := range workMelds {
				cp := cloneCards(m)
				sortHandAceLow(cp)
				bestMelds[i] = cp
			}
			bestLaidOff = cloneCards(curLaid)
			bestRemaining = make([]cards.Card, 0, len(defenderDeadwood)-len(curLaid))
			for i, c := range defenderDeadwood {
				if !used[i] {
					bestRemaining = append(bestRemaining, c)
				}
			}
		}

		for di, c := range defenderDeadwood {
			if used[di] {
				continue
			}
			for mi := range workMelds {
				if !canExtendMeld(workMelds[mi], c) {
					continue
				}
				orig := workMelds[mi]
				workMelds[mi] = append(workMelds[mi], c)
				used[di] = true
				curLaid = append(curLaid, c)

				dfs(curPts + DeadwoodValue(c))

				curLaid = curLaid[:len(curLaid)-1]
				used[di] = false
				workMelds[mi] = orig
			}
		}
	}

	dfs(0)
	return bestMelds, bestRemaining, bestLaidOff
}

func isSetMeld(meld []cards.Card) bool {
	if len(meld) < 3 {
		return false
	}
	r := AceLowRank(meld[0])
	for _, c := range meld[1:] {
		if AceLowRank(c) != r {
			return false
		}
	}
	return true
}

func canExtendMeld(meld []cards.Card, c cards.Card) bool {
	if len(meld) < 3 {
		return false
	}
	if isSetMeld(meld) {
		return len(meld) == 3 && AceLowRank(c) == AceLowRank(meld[0])
	}
	// Run meld: must match suit and extend either end (Ace-low only).
	if c.Suit != meld[0].Suit {
		return false
	}
	minR := AceLowRank(meld[0])
	maxR := AceLowRank(meld[0])
	for _, mc := range meld[1:] {
		r := AceLowRank(mc)
		if r < minR {
			minR = r
		}
		if r > maxR {
			maxR = r
		}
	}
	cr := AceLowRank(c)
	return cr == minR-1 || cr == maxR+1
}

var suitSortOrder = map[cards.Suit]int{
	cards.Clubs:    0,
	cards.Diamonds: 1,
	cards.Hearts:   2,
	cards.Spades:   3,
}

func sortHandAceLow(list []cards.Card) {
	sort.Slice(list, func(i, j int) bool {
		si := suitSortOrder[list[i].Suit]
		sj := suitSortOrder[list[j].Suit]
		if si != sj {
			return si < sj
		}
		return AceLowRank(list[i]) < AceLowRank(list[j])
	})
}
