package rummy500

import (
	"fmt"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// MeldKind identifies whether a table meld is a set or a run.
type MeldKind string

// Supported Rummy 500 meld kinds.
const (
	MeldSet MeldKind = "set"
	MeldRun MeldKind = "run"
)

// Meld represents a validated set or run laid onto the shared table.
type Meld struct {
	ID        string       `json:"id"`
	OwnerSeat int          `json:"ownerSeat"`
	Kind      MeldKind     `json:"kind"`
	Cards     []cards.Card `json:"cards"`
}

// CardPoints returns the Rummy 500 point value of c.
func CardPoints(c cards.Card, aceValue int) int {
	if c.IsJoker() {
		return 25
	}
	if c.Rank == cards.Ace {
		if aceValue == 10 {
			return 10
		}
		return 15
	}
	if c.Rank >= cards.Ten && c.Rank <= cards.King {
		return 10
	}
	return 5
}

// SumCardPoints returns the total point value of a slice of cards.
func SumCardPoints(list []cards.Card, aceValue int) int {
	total := 0
	for _, c := range list {
		total += CardPoints(c, aceValue)
	}
	return total
}

func cloneCards(src []cards.Card) []cards.Card {
	out := make([]cards.Card, len(src))
	copy(out, src)
	return out
}

// ValidateMeld checks whether raw forms a legal Rummy 500 Set (3–4 same rank, distinct suits)
// or Run (3+ same suit consecutive ranks, Ace low OR Ace high, never wrapping K-A-2).
// Returns the meld kind and canonically ordered cards.
func ValidateMeld(raw []cards.Card) (MeldKind, []cards.Card, bool) {
	if len(raw) < 3 {
		return "", nil, false
	}
	jokers := make([]cards.Card, 0, 2)
	naturals := make([]cards.Card, 0, len(raw))
	seenCards := make(map[cards.Card]bool, len(raw))
	for _, c := range raw {
		if !c.Valid() || seenCards[c] {
			return "", nil, false
		}
		seenCards[c] = true
		if c.IsJoker() {
			jokers = append(jokers, c)
		} else {
			naturals = append(naturals, c)
		}
	}
	if len(naturals) == 0 {
		return "", nil, false
	}

	// Check Set (3–4 cards, all naturals share rank and have distinct suits).
	if len(raw) <= 4 {
		setRank := naturals[0].Rank
		suits := make(map[cards.Suit]bool, len(naturals))
		isSet := true
		for _, c := range naturals {
			if c.Rank != setRank || suits[c.Suit] {
				isSet = false
				break
			}
			suits[c.Suit] = true
		}
		if isSet {
			ordered := cards.SortedBySuitRank(naturals)
			ordered = append(ordered, jokers...)
			return MeldSet, ordered, true
		}
	}

	// Check Run (same suit, consecutive ranks with Ace low=1 OR Ace high=14; no wrap).
	runSuit := naturals[0].Suit
	sameSuit := true
	for _, c := range naturals[1:] {
		if c.Suit != runSuit {
			sameSuit = false
			break
		}
	}
	if sameSuit {
		if ordered, ok := tryBuildRun(naturals, jokers, false); ok {
			return MeldRun, ordered, true
		}
		if ordered, ok := tryBuildRun(naturals, jokers, true); ok {
			return MeldRun, ordered, true
		}
	}

	return "", nil, false
}

func rankForRun(r cards.Rank, aceLow bool) int {
	if r == cards.Ace && aceLow {
		return 1
	}
	return int(r)
}

func tryBuildRun(naturals, jokers []cards.Card, aceLow bool) ([]cards.Card, bool) {
	if len(naturals) == 0 {
		return nil, false
	}
	sorted := make([]cards.Card, len(naturals))
	copy(sorted, naturals)
	sort.Slice(sorted, func(i, j int) bool {
		return rankForRun(sorted[i].Rank, aceLow) < rankForRun(sorted[j].Rank, aceLow)
	})

	// No duplicate ranks in a run.
	for i := 1; i < len(sorted); i++ {
		if rankForRun(sorted[i].Rank, aceLow) == rankForRun(sorted[i-1].Rank, aceLow) {
			return nil, false
		}
	}

	// Count interior gaps that must be filled by Jokers.
	gaps := 0
	for i := 1; i < len(sorted); i++ {
		diff := rankForRun(sorted[i].Rank, aceLow) - rankForRun(sorted[i-1].Rank, aceLow)
		gaps += diff - 1
	}
	if gaps > len(jokers) {
		return nil, false
	}

	// Ensure remaining Jokers can fit within valid rank bounds ([2..14] Ace-high, [1..13] Ace-low).
	lowBound, highBound := 2, 14
	if aceLow {
		lowBound, highBound = 1, 13
	}
	minRank := rankForRun(sorted[0].Rank, aceLow)
	maxRank := rankForRun(sorted[len(sorted)-1].Rank, aceLow)
	extra := len(jokers) - gaps
	room := (minRank - lowBound) + (highBound - maxRank)
	if extra > room {
		return nil, false
	}

	// Build ordered slice with Jokers slotted into interior gaps, then ends.
	out := make([]cards.Card, 0, len(sorted)+len(jokers))
	jkIdx := 0
	for i, c := range sorted {
		if i > 0 {
			prevR := rankForRun(sorted[i-1].Rank, aceLow)
			currR := rankForRun(c.Rank, aceLow)
			for r := prevR + 1; r < currR; r++ {
				out = append(out, jokers[jkIdx])
				jkIdx++
			}
		}
		out = append(out, c)
	}
	// Place remaining jokers at high end first if room, else low end.
	hiRoom := highBound - maxRank
	for jkIdx < len(jokers) {
		if hiRoom > 0 {
			out = append(out, jokers[jkIdx])
			hiRoom--
		} else {
			out = append([]cards.Card{jokers[jkIdx]}, out...)
		}
		jkIdx++
	}
	return out, true
}

// CanLayoff checks whether card can legally be laid off onto meld.
// Returns the updated meld cards if valid.
func CanLayoff(meld Meld, card cards.Card) ([]cards.Card, bool) {
	if !card.Valid() {
		return nil, false
	}
	combined := make([]cards.Card, 0, len(meld.Cards)+1)
	combined = append(combined, meld.Cards...)
	combined = append(combined, card)
	kind, ordered, ok := ValidateMeld(combined)
	if !ok || kind != meld.Kind {
		return nil, false
	}
	return ordered, true
}

// FindAllMelds returns up to maxResults valid 3–4 card melds inside hand.
func FindAllMelds(hand []cards.Card) [][]cards.Card {
	out := make([][]cards.Card, 0)
	// Sets by rank.
	byRank := make(map[cards.Rank][]cards.Card)
	bySuit := make(map[cards.Suit][]cards.Card)
	var jokers []cards.Card
	for _, c := range hand {
		if c.IsJoker() {
			jokers = append(jokers, c)
			continue
		}
		byRank[c.Rank] = append(byRank[c.Rank], c)
		bySuit[c.Suit] = append(bySuit[c.Suit], c)
	}

	// Natural sets (3 or 4) in deterministic rank order.
	for r := cards.Two; r <= cards.Ace; r++ {
		grp := byRank[r]
		uniq := uniqueBySuit(grp)
		if len(uniq) >= 3 {
			out = append(out, cloneCards(uniq))
		} else if len(uniq) == 2 && len(jokers) > 0 {
			cand := append(cloneCards(uniq), jokers[0])
			if _, ordered, ok := ValidateMeld(cand); ok {
				out = append(out, ordered)
			}
		}
	}

	// Runs by suit (Ace low & high) in deterministic suit order.
	for _, s := range []cards.Suit{cards.Clubs, cards.Diamonds, cards.Hearts, cards.Spades} {
		grp := bySuit[s]
		if len(grp) < 2 {
			continue
		}
		for _, aceLow := range []bool{false, true} {
			sorted := cloneCards(grp)
			sort.Slice(sorted, func(i, j int) bool {
				return rankForRun(sorted[i].Rank, aceLow) < rankForRun(sorted[j].Rank, aceLow)
			})
			for start := 0; start < len(sorted); start++ {
				for end := start + 2; end < len(sorted); end++ {
					slice := sorted[start : end+1]
					if _, ordered, ok := ValidateMeld(slice); ok {
						out = append(out, ordered)
					}
				}
				if len(jokers) > 0 && start+1 < len(sorted) {
					diff := rankForRun(sorted[start+1].Rank, aceLow) - rankForRun(sorted[start].Rank, aceLow)
					if diff == 1 || diff == 2 {
						cand := []cards.Card{sorted[start], sorted[start+1], jokers[0]}
						if _, ordered, ok := ValidateMeld(cand); ok {
							out = append(out, ordered)
						}
					}
				}
			}
		}
	}
	return out
}

func uniqueBySuit(list []cards.Card) []cards.Card {
	seen := make(map[cards.Suit]bool, 4)
	out := make([]cards.Card, 0, len(list))
	for _, c := range list {
		if !seen[c.Suit] {
			seen[c.Suit] = true
			out = append(out, c)
		}
	}
	return out
}

func canCardBeMeldedOrLaidOff(card cards.Card, handAfterPickup []cards.Card, tableMelds []Meld) bool {
	// Check layoff onto any existing table meld first.
	for _, m := range tableMelds {
		if _, ok := CanLayoff(m, card); ok {
			return true
		}
	}
	// Check forming a valid meld with cards from handAfterPickup.
	others := make([]cards.Card, 0, len(handAfterPickup))
	removed := false
	for _, c := range handAfterPickup {
		if !removed && c == card {
			removed = true
			continue
		}
		others = append(others, c)
	}
	// Check 2-other-card combinations (total meld size 3) — sufficient because any valid meld of size >=3 contains a subset of size 3 containing card (for sets/runs with/without jokers).
	for i := 0; i < len(others); i++ {
		for j := i + 1; j < len(others); j++ {
			cand := []cards.Card{card, others[i], others[j]}
			if _, _, ok := ValidateMeld(cand); ok {
				return true
			}
		}
	}
	return false
}

func meldLabel(m Meld) string {
	if m.Kind == MeldSet {
		for _, c := range m.Cards {
			if !c.IsJoker() {
				return fmt.Sprintf("Set of %ss", c.Rank.String())
			}
		}
		return "Set"
	}
	return "Run"
}
