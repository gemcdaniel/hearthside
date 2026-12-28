package cribbage

import (
	"fmt"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ScoreItem records one itemized scoring event for Show or Pegging display.
type ScoreItem struct {
	Category string       `json:"category"`
	Label    string       `json:"label"`
	Points   int          `json:"points"`
	Cards    []cards.Card `json:"cards,omitempty"`
}

// HandScore is the exact deterministic score and itemized breakdown for a 4-card hand + starter.
type HandScore struct {
	Total     int         `json:"total"`
	Breakdown []ScoreItem `json:"breakdown"`
}

// PipValue returns the Cribbage counting value of c (A=1, 2..9=face, 10/J/Q/K=10).
func PipValue(c cards.Card) int {
	switch c.Rank {
	case cards.Ace:
		return 1
	case cards.Ten, cards.Jack, cards.Queen, cards.King:
		return 10
	default:
		return int(c.Rank)
	}
}

// RunRank returns the Cribbage run-ordering rank of c (A=1, 2..10, J=11, Q=12, K=13).
func RunRank(c cards.Card) int {
	if c.Rank == cards.Ace {
		return 1
	}
	return int(c.Rank)
}

func cloneCards(src []cards.Card) []cards.Card {
	out := make([]cards.Card, len(src))
	copy(out, src)
	return out
}

// ScoreHand computes the exact Cribbage score and itemized breakdown for a 4-card hand
// plus starter card. When isCrib is true, a flush requires all 5 cards to match suit.
func ScoreHand(hand []cards.Card, starter cards.Card, isCrib bool) HandScore {
	result := HandScore{
		Breakdown: make([]ScoreItem, 0),
	}
	if len(hand) != 4 || !starter.Valid() {
		return result
	}

	all := make([]cards.Card, 0, 5)
	all = append(all, hand...)
	all = append(all, starter)

	// 1. Fifteens: check all non-empty subsets of the 5 cards summing to 15.
	for mask := 1; mask < (1 << 5); mask++ {
		sum := 0
		subset := make([]cards.Card, 0, 5)
		for i := 0; i < 5; i++ {
			if (mask & (1 << i)) != 0 {
				sum += PipValue(all[i])
				subset = append(subset, all[i])
			}
		}
		if sum == 15 {
			result.Breakdown = append(result.Breakdown, ScoreItem{
				Category: "fifteen",
				Label:    "Fifteen-2",
				Points:   2,
				Cards:    subset,
			})
			result.Total += 2
		}
	}

	// 2. Pairs: each unordered pair of matching rank scores +2.
	for i := 0; i < len(all); i++ {
		for j := i + 1; j < len(all); j++ {
			if all[i].Rank == all[j].Rank {
				result.Breakdown = append(result.Breakdown, ScoreItem{
					Category: "pair",
					Label:    fmt.Sprintf("Pair of %ss", all[i].Rank.String()),
					Points:   2,
					Cards:    []cards.Card{all[i], all[j]},
				})
				result.Total += 2
			}
		}
	}

	// 3. Runs: find longest consecutive run of distinct RunRanks, with full multiplicity.
	byRank := make(map[int][]cards.Card, 5)
	for _, c := range all {
		r := RunRank(c)
		byRank[r] = append(byRank[r], c)
	}
	ranks := make([]int, 0, len(byRank))
	for r := range byRank {
		ranks = append(ranks, r)
	}
	sort.Ints(ranks)

	bestLen := 0
	var bestSequences [][]int
	for i := 0; i < len(ranks); {
		j := i
		for j+1 < len(ranks) && ranks[j+1] == ranks[j]+1 {
			j++
		}
		runLen := j - i + 1
		if runLen >= 3 {
			seq := make([]int, runLen)
			copy(seq, ranks[i:j+1])
			if runLen > bestLen {
				bestLen = runLen
				bestSequences = [][]int{seq}
			} else if runLen == bestLen {
				bestSequences = append(bestSequences, seq)
			}
		}
		i = j + 1
	}

	for _, seq := range bestSequences {
		var combos [][]cards.Card
		combos = [][]cards.Card{{}}
		for _, r := range seq {
			group := byRank[r]
			next := make([][]cards.Card, 0, len(combos)*len(group))
			for _, prefix := range combos {
				for _, c := range group {
					row := make([]cards.Card, len(prefix)+1)
					copy(row, prefix)
					row[len(prefix)] = c
					next = append(next, row)
				}
			}
			combos = next
		}
		for _, combo := range combos {
			result.Breakdown = append(result.Breakdown, ScoreItem{
				Category: "run",
				Label:    fmt.Sprintf("Run of %d", bestLen),
				Points:   bestLen,
				Cards:    combo,
			})
			result.Total += bestLen
		}
	}

	// 4. Flush: hand flush (4) or full flush (5); crib requires all 5 matching suit.
	handSuit := hand[0].Suit
	handFlush := true
	for i := 1; i < len(hand); i++ {
		if hand[i].Suit != handSuit {
			handFlush = false
			break
		}
	}
	if handFlush {
		if starter.Suit == handSuit {
			result.Breakdown = append(result.Breakdown, ScoreItem{
				Category: "flush",
				Label:    "Flush (5)",
				Points:   5,
				Cards:    cloneCards(all),
			})
			result.Total += 5
		} else if !isCrib {
			result.Breakdown = append(result.Breakdown, ScoreItem{
				Category: "flush",
				Label:    "Flush (4)",
				Points:   4,
				Cards:    cloneCards(hand),
			})
			result.Total += 4
		}
	}

	// 5. His Nobs: Jack in hand matching starter suit (+1).
	for _, c := range hand {
		if c.Rank == cards.Jack && c.Suit == starter.Suit {
			result.Breakdown = append(result.Breakdown, ScoreItem{
				Category: "nobs",
				Label:    "His Nobs",
				Points:   1,
				Cards:    []cards.Card{c, starter},
			})
			result.Total++
			break
		}
	}

	return result
}

// ScorePeggingPlay scores the newly played card appended at the end of seq (with running total newCount).
func ScorePeggingPlay(seq []cards.Card, newCount int) []ScoreItem {
	items := make([]ScoreItem, 0, 3)
	n := len(seq)
	if n == 0 {
		return items
	}
	last := seq[n-1]

	switch newCount {
	case 15:
		items = append(items, ScoreItem{
			Category: "fifteen",
			Label:    "Fifteen-2",
			Points:   2,
			Cards:    cloneCards(seq),
		})
	case 31:
		items = append(items, ScoreItem{
			Category: "thirty_one",
			Label:    "Thirty-One (+2)",
			Points:   2,
			Cards:    cloneCards(seq),
		})
	}

	// Pairs / Royal Pairs (trailing identical ranks).
	sameCount := 1
	for i := n - 2; i >= 0; i-- {
		if seq[i].Rank == last.Rank {
			sameCount++
		} else {
			break
		}
	}
	switch sameCount {
	case 2:
		items = append(items, ScoreItem{
			Category: "pair",
			Label:    "Pair (+2)",
			Points:   2,
			Cards:    cloneCards(seq[n-2:]),
		})
	case 3:
		items = append(items, ScoreItem{
			Category: "pair_royal",
			Label:    "Pair Royal (+6)",
			Points:   6,
			Cards:    cloneCards(seq[n-3:]),
		})
	case 4:
		items = append(items, ScoreItem{
			Category: "double_pair_royal",
			Label:    "Double Pair Royal (+12)",
			Points:   12,
			Cards:    cloneCards(seq[n-4:]),
		})
	}

	// Runs during pegging: longest trailing suffix of length >= 3 with distinct consecutive ranks.
	for k := n; k >= 3; k-- {
		suffix := seq[n-k:]
		seen := make(map[int]bool, k)
		minR := 100
		maxR := -1
		dup := false
		for _, c := range suffix {
			r := RunRank(c)
			if seen[r] {
				dup = true
				break
			}
			seen[r] = true
			if r < minR {
				minR = r
			}
			if r > maxR {
				maxR = r
			}
		}
		if !dup && maxR-minR == k-1 {
			items = append(items, ScoreItem{
				Category: "run",
				Label:    fmt.Sprintf("Run of %d (+%d)", k, k),
				Points:   k,
				Cards:    cloneCards(suffix),
			})
			break
		}
	}

	return items
}
