package ginrummy

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction chooses a legal Gin Rummy move for seatIndex scaled by cfg.
func ComputeBotAction(s *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if s == nil {
		return Action{}, errors.New("missing ginrummy state")
	}
	if seatIndex < 0 || seatIndex >= len(s.Seats) {
		return Action{}, errors.New("invalid seat index")
	}

	rng := cards.NewRNG(s.RNGState ^ uint64(s.TurnCount+1)*0x9e3779b97f4a7c15 ^ uint64(seatIndex+1)*0xbf58476d1ce4e5b9)

	switch s.Phase {
	case PhaseFirstDraw:
		if seatIndex != s.ActiveSeatIndex {
			return Action{}, errors.New("not bot's turn")
		}
		if shouldTakeDiscard(s, seatIndex, cfg) {
			return Action{Kind: ActionDrawDiscard}, nil
		}
		return Action{Kind: ActionPassUpcard}, nil
	case PhaseDraw:
		if seatIndex != s.ActiveSeatIndex {
			return Action{}, errors.New("not bot's turn")
		}
		if !s.MustDrawStock && len(s.Discard) > 0 && shouldTakeDiscard(s, seatIndex, cfg) {
			return Action{Kind: ActionDrawDiscard}, nil
		}
		return Action{Kind: ActionDrawStock}, nil
	case PhaseDiscard:
		if seatIndex != s.ActiveSeatIndex {
			return Action{}, errors.New("not bot's turn")
		}
		if len(s.Hands[seatIndex]) == 0 {
			return Action{}, errors.New("no cards in hand")
		}
		return chooseDiscardOrKnock(s, seatIndex, cfg, rng), nil
	case PhaseHandSummary:
		return Action{Kind: ActionNextHand}, nil
	default:
		return Action{}, errors.New("game already finished")
	}
}

func shouldTakeDiscard(s *GameState, seatIndex int, cfg cards.BotConfig) bool {
	if len(s.Discard) == 0 {
		return false
	}
	top := s.Discard[len(s.Discard)-1]
	hand := s.Hands[seatIndex]
	before := EvaluateHand(hand)
	withCard := append(cloneCards(hand), top)
	_, after, _, _, _ := BestKnockDiscard(withCard, &top)

	// Easy: only take if it immediately adds a meld.
	if cfg.Difficulty == cards.DifficultyEasy {
		return len(after.Melds) > len(before.Melds)
	}

	// Medium/Hard: take if it completes a meld or cuts deadwood by >= 3 pts.
	if len(after.Melds) > len(before.Melds) {
		return true
	}
	return before.DeadwoodPoints-after.DeadwoodPoints >= 3
}

func chooseDiscardOrKnock(s *GameState, seatIndex int, cfg cards.BotConfig, rng *cards.RNG) Action {
	hand := s.Hands[seatIndex]
	bestDisc, bestEval, canKnock, isGin, isBigGin := BestKnockDiscard(hand, s.DrawnFromDiscard)

	if isBigGin {
		return Action{Kind: ActionKnock}
	}
	if isGin {
		return Action{Kind: ActionKnock, Card: bestDisc}
	}
	limit := s.effectiveKnockLimit()
	if canKnock && bestEval.DeadwoodPoints <= limit {
		if cfg.Difficulty == cards.DifficultyEasy {
			return Action{Kind: ActionKnock, Card: bestDisc}
		}
		// Medium/Hard: decide whether to knock now or hold for Gin based on traits & deadwood.
		knockCap := limit
		if cfg.Traits.RiskTolerance >= 0.65 && bestEval.DeadwoodPoints >= 2 && bestEval.DeadwoodPoints <= 4 && len(s.Stock) > 10 {
			// Risk-tolerant bots sometimes wait for Gin with tiny deadwood early.
			if rng.Intn(100) < 40 {
				knockCap = 0
			}
		}
		if cfg.Traits.Aggression >= 0.65 || len(s.Stock) <= 8 {
			knockCap = limit
		}
		if bestEval.DeadwoodPoints <= knockCap {
			return Action{Kind: ActionKnock, Card: bestDisc}
		}
	}

	// Pick discard from legal deadwood cards.
	legal := LegalDiscards(s, seatIndex)
	if len(legal) == 0 {
		return Action{Kind: ActionDiscard, Card: &hand[0]}
	}
	if cfg.Difficulty == cards.DifficultyEasy {
		ev := EvaluateHand(hand)
		var pool []cards.Card
		for _, c := range legal {
			if indexOfCard(ev.Deadwood, c) >= 0 {
				pool = append(pool, c)
			}
		}
		if len(pool) == 0 {
			pool = legal
		}
		c := pool[rng.Intn(len(pool))]
		return Action{Kind: ActionDiscard, Card: &c}
	}

	// Medium/Hard: discard card that leaves minimum deadwood while preserving pairs/connectors
	// and (on Hard) avoiding feeding opponent's known discard pickups.
	opp := 1 - seatIndex
	bestScore := -1e9
	chosen := legal[0]

	for _, c := range legal {
		idx := indexOfCard(hand, c)
		rem := make([]cards.Card, 0, len(hand)-1)
		rem = append(rem, hand[:idx]...)
		rem = append(rem, hand[idx+1:]...)
		ev := EvaluateHand(rem)
		score := float64(-ev.DeadwoodPoints)

		// Bonus for keeping pairs / suited connectors in remaining deadwood.
		score += pairConnectorBonus(ev.Deadwood) * 0.45

		// Hard: penalize cards matching rank or adjacent suit to opponent pickups.
		if cfg.Difficulty == cards.DifficultyHard {
			for _, pk := range s.OppPickups[opp] {
				if AceLowRank(pk) == AceLowRank(c) {
					score -= 2.5
				} else if pk.Suit == c.Suit && absInt(AceLowRank(pk)-AceLowRank(c)) <= 2 {
					score -= 1.8
				}
			}
		}

		if score > bestScore {
			bestScore = score
			chosen = c
		}
	}

	return Action{Kind: ActionDiscard, Card: &chosen}
}

func pairConnectorBonus(dw []cards.Card) float64 {
	bonus := 0.0
	for i := range dw {
		for j := i + 1; j < len(dw); j++ {
			if AceLowRank(dw[i]) == AceLowRank(dw[j]) {
				bonus += 1.5
			} else if dw[i].Suit == dw[j].Suit && absInt(AceLowRank(dw[i])-AceLowRank(dw[j])) <= 2 {
				bonus += 1.0
			}
		}
	}
	return bonus
}

func absInt(x int) int {
	if x < 0 {
		return -x
	}
	return x
}
