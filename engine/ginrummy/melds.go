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
	for _, idxs := range byRank {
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
	for _, idxs := range bySuit {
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

// ApplyLayoffs iteratively lays off eligible defender deadwood cards onto knockerMelds,
// cleanly handling chained run extensions (e.g., 6♥ then 7♥ onto 3♥-4♥-5♥).
func ApplyLayoffs(knockerMelds [][]cards.Card, defenderDeadwood []cards.Card) (updatedMelds [][]cards.Card, remainingDeadwood []cards.Card, laidOff []cards.Card) {
	updatedMelds = make([][]cards.Card, len(knockerMelds))
	for i, m := range knockerMelds {
		updatedMelds[i] = cloneCards(m)
	}
	remainingDeadwood = cloneCards(defenderDeadwood)
	laidOff = []cards.Card{}

	changed := true
	for changed {
		changed = false
		for di := 0; di < len(remainingDeadwood); di++ {
			c := remainingDeadwood[di]
			for mi := range updatedMelds {
				if canExtendMeld(updatedMelds[mi], c) {
					updatedMelds[mi] = append(updatedMelds[mi], c)
					sortHandAceLow(updatedMelds[mi])
					laidOff = append(laidOff, c)
					remainingDeadwood = append(remainingDeadwood[:di], remainingDeadwood[di+1:]...)
					changed = true
					break
				}
			}
			if changed {
				break
			}
		}
	}
	return updatedMelds, remainingDeadwood, laidOff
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
