package crazyeights

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

var allSuits = []cards.Suit{cards.Clubs, cards.Diamonds, cards.Hearts, cards.Spades}

// ComputeBotAction selects a legal Crazy Eights action blending cfg.Difficulty
// competence with cfg.Traits personality weights (D65, D66).
func ComputeBotAction(state *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if state == nil || state.Status != StatusPlaying {
		return Action{}, errors.New("game is not in playing state")
	}
	if state.Phase == PhaseHandSummary {
		return Action{Kind: ActionNextHand}, nil
	}
	if state.Phase != "" && state.Phase != PhasePlaying {
		return Action{}, errors.New("game is not in playing phase")
	}
	if seatIndex != state.ActiveSeatIndex {
		return Action{}, errors.New("not bot's turn")
	}

	moves := LegalActions(state, seatIndex)
	rng := cards.NewRNG(state.RNGState ^ uint64(state.TurnCount*31+seatIndex+1))

	if len(moves.PlayableCards) == 0 {
		if moves.CanDraw {
			return Action{Kind: ActionDrawCard}, nil
		}
		if moves.CanPass {
			return Action{Kind: ActionPassTurn}, nil
		}
		return Action{}, errors.New("no legal moves available")
	}

	nonEights := make([]cards.Card, 0, len(moves.PlayableCards))
	eights := make([]cards.Card, 0, len(moves.PlayableCards))
	for _, c := range moves.PlayableCards {
		if c.Rank == cards.Eight {
			eights = append(eights, c)
		} else {
			nonEights = append(nonEights, c)
		}
	}

	switch cfg.Difficulty {
	case cards.DifficultyEasy:
		return chooseEasyAction(nonEights, eights, rng), nil
	case cards.DifficultyHard:
		return chooseHardAction(state, seatIndex, nonEights, eights, cfg, rng), nil
	default:
		return chooseMediumAction(state, seatIndex, nonEights, eights), nil
	}
}

func chooseEasyAction(nonEights, eights []cards.Card, rng *cards.RNG) Action {
	// Usually play a random non-8; occasionally drop an 8 early for fun unpredictability.
	if len(nonEights) > 0 && (len(eights) == 0 || rng.Float64() >= 0.18) {
		return Action{Kind: ActionPlayCard, Card: nonEights[rng.Intn(len(nonEights))]}
	}
	return Action{
		Kind:         ActionPlayCard,
		Card:         eights[rng.Intn(len(eights))],
		DeclaredSuit: allSuits[rng.Intn(len(allSuits))],
	}
}

func chooseMediumAction(state *GameState, seatIndex int, nonEights, eights []cards.Card) Action {
	hand := state.Hands[seatIndex]
	if len(nonEights) > 0 {
		best := nonEights[0]
		bestScore := mediumCardScore(best, hand)
		for _, c := range nonEights[1:] {
			if sc := mediumCardScore(c, hand); sc > bestScore {
				best = c
				bestScore = sc
			}
		}
		return Action{Kind: ActionPlayCard, Card: best}
	}
	return Action{
		Kind:         ActionPlayCard,
		Card:         eights[0],
		DeclaredSuit: bestSuitByCount(hand),
	}
}

func mediumCardScore(c cards.Card, hand []cards.Card) float64 {
	// Shed high-point cards first, preferring suits we hold multiple of.
	suitCount := len(cards.FilterBySuit(hand, c.Suit))
	return float64(CardPoints(c))*2.0 + float64(suitCount)*1.5
}

func chooseHardAction(
	state *GameState,
	seatIndex int,
	nonEights, eights []cards.Card,
	cfg cards.BotConfig,
	rng *cards.RNG,
) Action {
	hand := state.Hands[seatIndex]
	leaderThreat := minOpponentHandCount(state, seatIndex) <= 2

	// Disrupt a leader at 1-2 cards with an 8 if WildcardBias/Aggression favors it.
	if len(eights) > 0 && leaderThreat && len(nonEights) > 0 {
		disruptChance := 0.35 + cfg.Traits.WildcardBias*0.4 + cfg.Traits.Aggression*0.2
		if rng.Float64() < disruptChance {
			suit := chooseStrategicSuit(state, seatIndex, hand, cfg)
			return Action{Kind: ActionPlayCard, Card: eights[0], DeclaredSuit: suit}
		}
	}

	if len(nonEights) > 0 {
		best := nonEights[0]
		bestScore := hardCardScore(state, seatIndex, best, hand, cfg)
		for _, c := range nonEights[1:] {
			if sc := hardCardScore(state, seatIndex, c, hand, cfg); sc > bestScore {
				best = c
				bestScore = sc
			}
		}
		return Action{Kind: ActionPlayCard, Card: best}
	}

	return Action{
		Kind:         ActionPlayCard,
		Card:         eights[0],
		DeclaredSuit: chooseStrategicSuit(state, seatIndex, hand, cfg),
	}
}

func hardCardScore(state *GameState, seatIndex int, c cards.Card, hand []cards.Card, cfg cards.BotConfig) float64 {
	suitCount := len(cards.FilterBySuit(hand, c.Suit))
	pointsWeight := 1.5 + cfg.Traits.DefensiveBias*1.5
	voidHits := countOpponentsVoidInSuit(state, seatIndex, c.Suit)
	voidWeight := 4.0 + cfg.Traits.Aggression*5.0
	return float64(CardPoints(c))*pointsWeight + float64(suitCount)*2.0 + float64(voidHits)*voidWeight
}

func chooseStrategicSuit(state *GameState, seatIndex int, hand []cards.Card, cfg cards.BotConfig) cards.Suit {
	bestSuit := allSuits[0]
	bestScore := -1e9
	for _, suit := range allSuits {
		ownCount := 0
		for _, c := range hand {
			if c.Rank != cards.Eight && c.Suit == suit {
				ownCount++
			}
		}
		voidHits := countOpponentsVoidInSuit(state, seatIndex, suit)
		score := float64(ownCount)*3.0 + float64(voidHits)*(2.5+cfg.Traits.Aggression*4.0)
		if score > bestScore {
			bestScore = score
			bestSuit = suit
		}
	}
	return bestSuit
}

func bestSuitByCount(hand []cards.Card) cards.Suit {
	counts := make(map[cards.Suit]int, 4)
	for _, c := range hand {
		if c.Rank != cards.Eight {
			counts[c.Suit]++
		}
	}
	best := cards.Hearts
	bestCount := -1
	for _, suit := range allSuits {
		if counts[suit] > bestCount {
			bestCount = counts[suit]
			best = suit
		}
	}
	return best
}

func countOpponentsVoidInSuit(state *GameState, seatIndex int, suit cards.Suit) int {
	hits := 0
	for i := range state.Seats {
		if i == seatIndex {
			continue
		}
		for _, voidSuit := range state.VoidSuits[i] {
			if voidSuit == suit {
				hits++
				break
			}
		}
	}
	return hits
}

func minOpponentHandCount(state *GameState, seatIndex int) int {
	best := 999
	for i, h := range state.Hands {
		if i == seatIndex {
			continue
		}
		if len(h) < best {
			best = len(h)
		}
	}
	return best
}
