package euchre

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction chooses a legal 2v2 Euchre action for seatIndex scaled by cfg.
func ComputeBotAction(s *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if s == nil {
		return Action{}, errors.New("missing euchre state")
	}
	if seatIndex < 0 || seatIndex >= len(s.Seats) {
		return Action{}, errors.New("invalid seat index")
	}

	rng := cards.NewRNG(s.RNGState ^ uint64(s.TurnCount+1)*0x9e3779b97f4a7c15 ^ uint64(seatIndex+1)*0xbf58476d1ce4e5b9)

	switch s.Phase {
	case PhaseBidRound1:
		if seatIndex != s.ActiveSeatIndex {
			return Action{}, errors.New("not bot's turn")
		}
		return chooseBidRound1(s, seatIndex, cfg, rng), nil
	case PhaseDealerDiscard:
		if seatIndex != s.ActiveSeatIndex {
			return Action{}, errors.New("not bot's turn")
		}
		if len(s.Hands[seatIndex]) == 0 {
			return Action{}, errors.New("no cards to discard")
		}
		c := chooseDiscard(s.Hands[seatIndex], s.TrumpSuit)
		return Action{Kind: ActionDiscard, Card: &c}, nil
	case PhaseBidRound2:
		if seatIndex != s.ActiveSeatIndex {
			return Action{}, errors.New("not bot's turn")
		}
		return chooseBidRound2(s, seatIndex, cfg, rng), nil
	case PhasePlaying:
		legal := LegalCards(s, seatIndex)
		if len(legal) == 0 {
			return Action{}, errors.New("no legal cards to play")
		}
		c := choosePlayCard(s, seatIndex, legal, cfg, rng)
		return Action{Kind: ActionPlayCard, Card: &c}, nil
	case PhaseHandSummary:
		return Action{Kind: ActionNextHand}, nil
	default:
		return Action{}, errors.New("game already finished")
	}
}

func evaluateTrumpHand(hand []cards.Card, trump cards.Suit) float64 {
	score := 0.0
	trumpCount := 0
	suitCounts := make(map[cards.Suit]int)

	for _, c := range hand {
		eff := EffectiveSuit(c, trump)
		suitCounts[eff]++
		if IsRightBower(c, trump) {
			score += 3.2
			trumpCount++
		} else if IsLeftBower(c, trump) {
			score += 2.6
			trumpCount++
		} else if eff == trump {
			trumpCount++
			switch c.Rank {
			case cards.Ace:
				score += 1.9
			case cards.King:
				score += 1.5
			case cards.Queen:
				score += 1.2
			case cards.Ten:
				score += 0.9
			default:
				score += 0.6
			}
		} else if c.Rank == cards.Ace {
			score += 1.2
		}
	}

	if trumpCount >= 3 {
		score += 1.0
	}
	// Reward void off-suits when holding trump.
	if trumpCount >= 2 {
		for _, suit := range []cards.Suit{cards.Clubs, cards.Diamonds, cards.Hearts, cards.Spades} {
			if suit != trump && suitCounts[suit] == 0 {
				score += 0.6
			}
		}
	}
	return score
}

func bidThreshold(cfg cards.BotConfig, base float64) float64 {
	// High aggression/risk calls thinner; high defense calls tighter.
	return base - (cfg.Traits.Aggression-0.5)*1.2 - (cfg.Traits.RiskTolerance-0.5)*0.8 + (cfg.Traits.DefensiveBias-0.5)*0.9
}

func chooseBidRound1(s *GameState, seatIndex int, cfg cards.BotConfig, rng *cards.RNG) Action {
	hand := s.Hands[seatIndex]
	trump := s.TurnedCard.Suit
	evalHand := hand
	if seatIndex == s.DealerSeat {
		evalHand = append(cloneCards(hand), s.TurnedCard)
	}
	str := evaluateTrumpHand(evalHand, trump)
	if cfg.Difficulty == cards.DifficultyEasy {
		str += float64(rng.Intn(100)-50) / 80.0
	}

	// Slightly avoid ordering up opponent dealer a tiny card unless strong.
	threshold := bidThreshold(cfg, 5.4)
	if TeamOf(seatIndex) == TeamOf(s.DealerSeat) {
		threshold -= 0.4
	}
	if str >= threshold {
		aloneThreshold := bidThreshold(cfg, 8.6)
		alone := cfg.Difficulty != cards.DifficultyEasy && str >= aloneThreshold
		return Action{Kind: ActionOrderUp, Alone: alone}
	}
	return Action{Kind: ActionPass}
}

func chooseBidRound2(s *GameState, seatIndex int, cfg cards.BotConfig, rng *cards.RNG) Action {
	suits := LegalCallSuits(s, seatIndex)
	if len(suits) == 0 {
		return Action{Kind: ActionPass}
	}
	bestSuit := suits[0]
	bestStr := -1.0
	for _, suit := range suits {
		str := evaluateTrumpHand(s.Hands[seatIndex], suit)
		if str > bestStr {
			bestStr = str
			bestSuit = suit
		}
	}

	canPass := CanPassBid(s, seatIndex)
	if !canPass {
		alone := cfg.Difficulty == cards.DifficultyHard && bestStr >= bidThreshold(cfg, 8.8)
		return Action{Kind: ActionCallTrump, Suit: bestSuit, Alone: alone}
	}

	if cfg.Difficulty == cards.DifficultyEasy {
		bestStr += float64(rng.Intn(100)-50) / 80.0
	}
	if bestStr >= bidThreshold(cfg, 5.2) {
		alone := cfg.Difficulty != cards.DifficultyEasy && bestStr >= bidThreshold(cfg, 8.6)
		return Action{Kind: ActionCallTrump, Suit: bestSuit, Alone: alone}
	}
	return Action{Kind: ActionPass}
}

func chooseDiscard(hand []cards.Card, trump cards.Suit) cards.Card {
	suitCounts := make(map[cards.Suit]int)
	for _, c := range hand {
		suitCounts[EffectiveSuit(c, trump)]++
	}

	bestIdx := 0
	bestPenalty := 1000
	for i, c := range hand {
		eff := EffectiveSuit(c, trump)
		penalty := int(c.Rank)
		if eff == trump {
			penalty += 200
		} else if c.Rank == cards.Ace {
			penalty += 80
		} else if suitCounts[eff] == 1 {
			penalty -= 15 // prefer creating a void
		}
		if penalty < bestPenalty {
			bestPenalty = penalty
			bestIdx = i
		}
	}
	return hand[bestIdx]
}

func choosePlayCard(s *GameState, seatIndex int, legal []cards.Card, cfg cards.BotConfig, rng *cards.RNG) cards.Card {
	if len(legal) == 1 {
		return legal[0]
	}

	if cfg.Difficulty == cards.DifficultyEasy {
		return legal[rng.Intn(len(legal))]
	}

	trump := s.TrumpSuit
	leading := len(s.CurrentTrick.Cards) == 0
	myTeam := TeamOf(seatIndex)

	if leading {
		// Maker with Right Bower leads trump to draw out opponents' trump.
		if s.MakerTeam == myTeam {
			for _, c := range legal {
				if IsRightBower(c, trump) {
					return c
				}
			}
		}
		// Lead off-suit Ace if available (clean winner).
		for _, c := range legal {
			if EffectiveSuit(c, trump) != trump && c.Rank == cards.Ace {
				return c
			}
		}
		// Otherwise lead highest non-trump or lowest legal card.
		best := legal[0]
		for _, c := range legal[1:] {
			effC := EffectiveSuit(c, trump)
			effB := EffectiveSuit(best, trump)
			if effB == trump && effC != trump {
				best = c
			} else if effC != trump && effB != trump && c.Rank > best.Rank {
				best = c
			} else if effC == trump && effB == trump && CardStrength(c, trump, trump) < CardStrength(best, trump, trump) {
				best = c
			}
		}
		return best
	}

	// Following a trick.
	leadSuit := s.CurrentTrick.LeadSuit
	winningSeat := s.CurrentTrick.Cards[0].Seat
	bestStr := CardStrength(s.CurrentTrick.Cards[0].Card, leadSuit, trump)
	for _, tp := range s.CurrentTrick.Cards[1:] {
		str := CardStrength(tp.Card, leadSuit, trump)
		if str > bestStr {
			bestStr = str
			winningSeat = tp.Seat
		}
	}

	partnerWinning := TeamOf(winningSeat) == myTeam
	if partnerWinning {
		// Don't over-trump a winning partner — throw lowest legal card.
		return weakestCard(legal, leadSuit, trump)
	}

	// Opponent is winning: play the lowest winning card if we have one.
	winnerIdx := -1
	winnerStr := 999
	for i, c := range legal {
		str := CardStrength(c, leadSuit, trump)
		if str > bestStr && str < winnerStr {
			winnerStr = str
			winnerIdx = i
		}
	}
	if winnerIdx >= 0 {
		return legal[winnerIdx]
	}

	// Cannot win: throw weakest card.
	return weakestCard(legal, leadSuit, trump)
}

func weakestCard(list []cards.Card, leadSuit, trump cards.Suit) cards.Card {
	best := list[0]
	bestStr := CardStrength(best, leadSuit, trump)
	for _, c := range list[1:] {
		str := CardStrength(c, leadSuit, trump)
		if str < bestStr || (str == bestStr && c.Rank < best.Rank) {
			bestStr = str
			best = c
		}
	}
	return best
}
