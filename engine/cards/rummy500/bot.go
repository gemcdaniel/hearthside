package rummy500

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction picks a legal Rummy 500 action tuned by difficulty.
func ComputeBotAction(g *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if err := validateState(g); err != nil {
		return Action{}, err
	}
	if seatIndex < 0 || seatIndex >= len(g.Seats) {
		return Action{}, errors.New("invalid seat index")
	}
	if seatIndex != g.Turn {
		return Action{}, errors.New("not bot's turn")
	}
	hand := g.Hands[seatIndex]

	switch g.Phase {
	case PhaseDraw:
		// Evaluate discard-pile pickups (Easy checks top only; Medium/Hard evaluate buried pickups).
		if len(g.DiscardPile) > 0 && cfg.Difficulty != cards.DifficultyEasy {
			bestIdx := -1
			bestGain := 0
			start := len(g.DiscardPile) - 1
			if cfg.Difficulty == cards.DifficultyHard {
				start = 0
			} else if len(g.DiscardPile) > 3 {
				start = len(g.DiscardPile) - 3
			}
			for idx := start; idx < len(g.DiscardPile); idx++ {
				picked := g.DiscardPile[idx]
				taken := g.DiscardPile[idx:]
				candHand := append(cloneCards(hand), taken...)
				if !canCardBeMeldedOrLaidOff(picked, candHand, g.TableMelds) {
					continue
				}
				gain := CardPoints(picked, g.Options.AceValue)
				// Penalize taking deep buried junk slightly unless we can meld well.
				if len(taken) > 1 {
					gain -= (len(taken) - 1) * 4
				}
				if gain > bestGain {
					bestGain = gain
					bestIdx = idx
				}
			}
			if bestIdx >= 0 {
				idx := bestIdx
				return Action{Type: ActionDrawDiscard, DiscardIndex: &idx}, nil
			}
		}
		return Action{Type: ActionDrawStock}, nil

	case PhaseMeldAndLayoff:
		// 1. Prioritize satisfying MustMeldCard first so we never deadlock.
		if g.MustMeldCard != nil {
			target := *g.MustMeldCard
			// Try layoff onto existing meld.
			for _, m := range g.TableMelds {
				if _, ok := CanLayoff(m, target); ok {
					return Action{Type: ActionLayoff, Card: &target, MeldID: m.ID}, nil
				}
			}
			// Try forming a meld containing target.
			melds := FindAllMelds(hand)
			for _, meld := range melds {
				if cards.HasCard(meld, target) {
					return Action{Type: ActionMeld, Cards: meld}, nil
				}
			}
			// Fallback 2-other-card scan (mirrors canCardBeMeldedOrLaidOff so bots with 2 Jokers never deadlock).
			others := make([]cards.Card, 0, len(hand))
			removed := false
			for _, c := range hand {
				if !removed && c == target {
					removed = true
					continue
				}
				others = append(others, c)
			}
			for i := 0; i < len(others); i++ {
				for j := i + 1; j < len(others); j++ {
					cand := []cards.Card{target, others[i], others[j]}
					if _, ordered, ok := ValidateMeld(cand); ok {
						return Action{Type: ActionMeld, Cards: ordered}, nil
					}
				}
			}
		}

		// 2. Lay down profitable melds (Hard picks highest-point meld; Easy melds first found).
		melds := FindAllMelds(hand)
		if len(melds) > 0 {
			bestMeld := melds[0]
			if cfg.Difficulty != cards.DifficultyEasy {
				bestPts := SumCardPoints(bestMeld, g.Options.AceValue)
				for _, m := range melds[1:] {
					if pts := SumCardPoints(m, g.Options.AceValue); pts > bestPts {
						bestPts = pts
						bestMeld = m
					}
				}
			}
			return Action{Type: ActionMeld, Cards: bestMeld}, nil
		}

		// 3. Lay off onto any table meld (avoid giving opponent easy last-card help? Laying off scores points directly).
		for _, c := range hand {
			for _, m := range g.TableMelds {
				if _, ok := CanLayoff(m, c); ok {
					cardCopy := c
					return Action{Type: ActionLayoff, Card: &cardCopy, MeldID: m.ID}, nil
				}
			}
		}

		// 4. Discard highest deadwood card that does not look like a live Joker.
		if len(hand) == 0 {
			return Action{}, errors.New("empty hand")
		}
		discard := hand[0]
		if cfg.Difficulty != cards.DifficultyEasy {
			bestVal := -1
			for _, c := range hand {
				if c.IsJoker() {
					continue
				}
				val := CardPoints(c, g.Options.AceValue)
				if val > bestVal {
					bestVal = val
					discard = c
				}
			}
		}
		return Action{Type: ActionDiscard, Card: &discard}, nil

	case PhaseHandSummary:
		return Action{Type: ActionNextHand}, nil

	default:
		return Action{}, errors.New("no bot action available in current phase")
	}
}
