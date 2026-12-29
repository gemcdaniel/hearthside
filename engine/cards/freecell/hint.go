package freecell

import (
	"fmt"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

type scoredHint struct {
	hint  Hint
	score int
}

func maximalRunStart(col []cards.Card) int {
	if len(col) == 0 {
		return 0
	}
	idx := len(col) - 1
	for idx > 0 {
		if isRed(col[idx-1]) != isRed(col[idx]) && aceLowRank(col[idx-1]) == aceLowRank(col[idx])+1 {
			idx--
		} else {
			break
		}
	}
	return idx
}

func previewMoveHash(st *GameState, m Move) uint64 {
	cp := cloneState(st)
	switch m.FromPile {
	case PileFreeCell:
		c := *cp.FreeCells[m.FromIndex]
		cp.FreeCells[m.FromIndex] = nil
		applyDest(cp, m, []cards.Card{c})
	case PileCascade:
		col := cp.Cascades[m.FromIndex]
		start := m.CardIndex
		if start < 0 {
			start = len(col) - 1
		}
		mv := cloneCardSlice(col[start:])
		cp.Cascades[m.FromIndex] = col[:start]
		applyDest(cp, m, mv)
	}
	return stateHash(cp)
}

func applyDest(st *GameState, m Move, moving []cards.Card) {
	switch m.ToPile {
	case PileFreeCell:
		cp := moving[0]
		st.FreeCells[m.ToIndex] = &cp
	case PileFoundation:
		st.Foundations[m.ToIndex] = append(st.Foundations[m.ToIndex], moving[0])
	case PileCascade:
		st.Cascades[m.ToIndex] = append(st.Cascades[m.ToIndex], moving...)
	}
}

// GetHint returns the highest-value constructive move while avoiding previously visited states.
func GetHint(st *GameState) *Hint {
	if st == nil || st.Won {
		return nil
	}
	candidates := make([]scoredHint, 0, 24)
	add := func(m Move, card cards.Card, score int, reason string) {
		if _, err := ValidateMove(st, m); err != nil {
			return
		}
		if st.hasRecentHash(previewMoveHash(st, m)) {
			return
		}
		candidates = append(candidates, scoredHint{
			hint:  Hint{Move: m, Reason: reason, Card: card.String()},
			score: score,
		})
	}

	// 1. Free cell -> Foundation / Cascade
	for fc := 0; fc < 4; fc++ {
		if st.FreeCells[fc] == nil {
			continue
		}
		c := *st.FreeCells[fc]
		fi := suitFoundationIndex(c.Suit)
		if fi >= 0 {
			bonus := 120
			if aceLowRank(c) <= 2 {
				bonus = 160
			}
			add(Move{FromPile: PileFreeCell, FromIndex: fc, ToPile: PileFoundation, ToIndex: fi}, c, bonus, fmt.Sprintf("Send %s to its foundation", c.String()))
		}
		for to := 0; to < 8; to++ {
			if len(st.Cascades[to]) > 0 {
				add(Move{FromPile: PileFreeCell, FromIndex: fc, ToPile: PileCascade, ToIndex: to}, c, 85, fmt.Sprintf("Build %s onto column %d", c.String(), to+1))
			} else {
				add(Move{FromPile: PileFreeCell, FromIndex: fc, ToPile: PileCascade, ToIndex: to}, c, 25, fmt.Sprintf("Free a cell by placing %s in empty column %d", c.String(), to+1))
			}
		}
	}

	// 2. Cascade -> Foundation / Cascade / Free cell
	for from := 0; from < 8; from++ {
		col := st.Cascades[from]
		if len(col) == 0 {
			continue
		}
		top := col[len(col)-1]
		fi := suitFoundationIndex(top.Suit)
		if fi >= 0 {
			bonus := 115
			if aceLowRank(top) <= 2 {
				bonus = 155
			}
			add(Move{FromPile: PileCascade, FromIndex: from, CardIndex: len(col) - 1, ToPile: PileFoundation, ToIndex: fi}, top, bonus, fmt.Sprintf("Move %s to its foundation", top.String()))
		}

		runStart := maximalRunStart(col)
		// Consider full maximal run (or single top card if splitting reveals Ace/2).
		checkIndices := []int{runStart}
		if runStart < len(col)-1 {
			checkIndices = append(checkIndices, len(col)-1)
		}
		for _, start := range checkIndices {
			bottom := col[start]
			revealsAceTwo := start > 0 && aceLowRank(col[start-1]) <= 2
			clearsCol := start == 0
			for to := 0; to < 8; to++ {
				if to == from {
					continue
				}
				targetEmpty := len(st.Cascades[to]) == 0
				if clearsCol && targetEmpty {
					continue
				}
				score := 70
				if !targetEmpty {
					score = 80
					if start == runStart {
						score += 15
					}
					if revealsAceTwo {
						score += 35
					}
					if clearsCol {
						score += 30
					}
				} else {
					if revealsAceTwo {
						score += 45
					} else if start == 0 {
						continue
					} else {
						score = 38
					}
				}
				reason := fmt.Sprintf("Move %s to column %d", bottom.String(), to+1)
				if start < len(col)-1 {
					reason = fmt.Sprintf("Move %s stack to column %d", bottom.String(), to+1)
				}
				add(Move{FromPile: PileCascade, FromIndex: from, CardIndex: start, ToPile: PileCascade, ToIndex: to}, bottom, score, reason)
			}
		}

		// Moving a blocker card to a free cell is useful when it exposes an Ace/2 or clears a column.
		for fc := 0; fc < 4; fc++ {
			if st.FreeCells[fc] != nil {
				continue
			}
			score := 15
			if len(col) == 1 {
				score = 40
			} else if aceLowRank(col[len(col)-2]) <= 2 {
				score = 65
			}
			add(Move{FromPile: PileCascade, FromIndex: from, CardIndex: len(col) - 1, ToPile: PileFreeCell, ToIndex: fc}, top, score, fmt.Sprintf("Park %s in a free cell", top.String()))
			break
		}
	}

	if len(candidates) == 0 {
		return nil
	}
	best := candidates[0]
	for _, c := range candidates[1:] {
		if c.score > best.score {
			best = c
		}
	}
	return &best.hint
}
