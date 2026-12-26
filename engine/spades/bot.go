package spades

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction chooses a legal 2v2 Spades bid or play scaled by cfg.
func ComputeBotAction(s *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if s == nil {
		return Action{}, errors.New("missing spades state")
	}
	if seatIndex < 0 || seatIndex >= len(s.Seats) {
		return Action{}, errors.New("invalid seat index")
	}

	rng := cards.NewRNG(s.RNGState ^ uint64(s.TurnCount+1)*0x9e3779b97f4a7c15 ^ uint64(seatIndex+1)*0xbf58476d1ce4e5b9)

	switch s.Phase {
	case PhaseBidding:
		if seatIndex != s.ActiveSeatIndex {
			return Action{}, errors.New("not bot's turn")
		}
		bid := chooseBid(s, seatIndex, cfg, rng)
		return Action{Kind: ActionBid, Bid: &bid}, nil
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

func chooseBid(s *GameState, seatIndex int, cfg cards.BotConfig, rng *cards.RNG) int {
	hand := s.Hands[seatIndex]
	spadeCount := 0
	highSpades := 0
	highOffSuit := 0
	suitCounts := make(map[cards.Suit]int)
	tricks := 0.0

	for _, c := range hand {
		suitCounts[c.Suit]++
		if c.Suit == cards.Spades {
			spadeCount++
			switch c.Rank {
			case cards.Ace:
				tricks += 1.0
				highSpades++
			case cards.King:
				tricks += 0.85
				highSpades++
			case cards.Queen:
				tricks += 0.65
				highSpades++
			case cards.Jack:
				tricks += 0.35
			}
		} else {
			switch c.Rank {
			case cards.Ace:
				tricks += 0.9
				highOffSuit++
			case cards.King:
				tricks += 0.55
				highOffSuit++
			case cards.Queen:
				if c.Rank == cards.Queen {
					tricks += 0.25
				}
			}
		}
	}

	// Extra spades and short off-suits add ruffing value.
	if spadeCount >= 4 {
		tricks += float64(spadeCount-3) * 0.45
	}
	for _, suit := range []cards.Suit{cards.Clubs, cards.Diamonds, cards.Hearts} {
		if spadeCount >= 2 && suitCounts[suit] == 0 {
			tricks += 0.7
		} else if spadeCount >= 2 && suitCounts[suit] == 1 {
			tricks += 0.35
		}
	}

	// Consider Nil (0) when no high Spades (Q/K/A) and very weak off-suit cards.
	partnerBid := s.Bids[PartnerOf(seatIndex)]
	if partnerBid != 0 && highSpades == 0 && spadeCount <= 3 && highOffSuit == 0 {
		nilChance := 0.45 + cfg.Traits.RiskTolerance*0.35 + cfg.Traits.WildcardBias*0.2
		if cfg.Difficulty == cards.DifficultyEasy {
			nilChance *= 0.35
		}
		if float64(rng.Intn(100))/100.0 < nilChance {
			return 0
		}
	}

	// Slight personality adjustment.
	if cfg.Traits.Aggression >= 0.65 {
		tricks += 0.25
	} else if cfg.Traits.DefensiveBias >= 0.65 {
		tricks -= 0.25
	}

	bid := int(tricks + 0.35)
	if cfg.Difficulty == cards.DifficultyEasy {
		bid += rng.Intn(3) - 1
	}
	// Never return 0 accidentally for non-Nil hands so bots stay realistic & reach targetScore.
	if bid < 1 {
		bid = 1
	}
	if bid > 7 {
		bid = 7
	}
	return bid
}

func choosePlayCard(s *GameState, seatIndex int, legal []cards.Card, cfg cards.BotConfig, rng *cards.RNG) cards.Card {
	if len(legal) == 1 {
		return legal[0]
	}
	if cfg.Difficulty == cards.DifficultyEasy {
		return legal[rng.Intn(len(legal))]
	}

	myTeam := TeamOf(seatIndex)
	partner := PartnerOf(seatIndex)
	iAmNil := s.Bids[seatIndex] == 0
	partnerIsNil := s.Bids[partner] == 0
	leading := len(s.CurrentTrick.Cards) == 0

	teamContract := 0
	teamContractTricks := 0
	for _, st := range []int{myTeam, myTeam + 2} {
		if s.Bids[st] > 0 {
			teamContract += s.Bids[st]
			teamContractTricks += s.TricksWon[st]
		}
	}
	contractMet := teamContractTricks >= teamContract
	avoidBags := contractMet && (cfg.Difficulty == cards.DifficultyHard || s.TeamBags[myTeam] >= 7)

	if leading {
		if iAmNil {
			return lowestCard(legal)
		}
		// Hard bot: protect Nil partner by leading high cards to cover them.
		if partnerIsNil && cfg.Difficulty == cards.DifficultyHard {
			return highestNonSpadeOrHighest(legal)
		}
		// Hard bot: lead low against an opponent Nil to try to set them.
		oppTeam := 1 - myTeam
		if cfg.Difficulty == cards.DifficultyHard && (s.Bids[oppTeam] == 0 || s.Bids[oppTeam+2] == 0) {
			return lowestCard(legal)
		}
		if avoidBags {
			return lowestCard(legal)
		}
		// Lead off-suit Ace if holding one; else lowest safe card.
		for _, c := range legal {
			if c.Suit != cards.Spades && c.Rank == cards.Ace {
				return c
			}
		}
		return lowestCard(legal)
	}

	// Following a trick.
	leadSuit := s.CurrentTrick.LeadSuit
	winningSeat := s.CurrentTrick.Cards[0].Seat
	bestStr := CardStrength(s.CurrentTrick.Cards[0].Card, leadSuit)
	for _, tp := range s.CurrentTrick.Cards[1:] {
		str := CardStrength(tp.Card, leadSuit)
		if str > bestStr {
			bestStr = str
			winningSeat = tp.Seat
		}
	}

	// If I bid Nil, always try to duck under bestStr.
	if iAmNil {
		return highestCardUnder(legal, leadSuit, bestStr)
	}

	// Cover Nil partner if they are currently winning the trick!
	if partnerIsNil && winningSeat == partner {
		winner := lowestWinningCard(legal, leadSuit, bestStr)
		if winner != nil {
			return *winner
		}
	}

	// If partner (non-Nil) is already winning, dump weakest card.
	if TeamOf(winningSeat) == myTeam {
		return weakestCard(legal, leadSuit)
	}

	// Opponent is winning: if contract not met (or not avoiding bags), try lowest winning card.
	if !avoidBags {
		if winner := lowestWinningCard(legal, leadSuit, bestStr); winner != nil {
			return *winner
		}
	}

	return weakestCard(legal, leadSuit)
}

func lowestCard(list []cards.Card) cards.Card {
	best := list[0]
	for _, c := range list[1:] {
		if c.Rank < best.Rank {
			best = c
		}
	}
	return best
}

func highestNonSpadeOrHighest(list []cards.Card) cards.Card {
	bestIdx := -1
	for i, c := range list {
		if c.Suit != cards.Spades {
			if bestIdx < 0 || c.Rank > list[bestIdx].Rank {
				bestIdx = i
			}
		}
	}
	if bestIdx >= 0 {
		return list[bestIdx]
	}
	best := list[0]
	for _, c := range list[1:] {
		if c.Rank > best.Rank {
			best = c
		}
	}
	return best
}

func weakestCard(list []cards.Card, leadSuit cards.Suit) cards.Card {
	best := list[0]
	bestStr := CardStrength(best, leadSuit)
	for _, c := range list[1:] {
		str := CardStrength(c, leadSuit)
		if str < bestStr || (str == bestStr && c.Rank < best.Rank) {
			bestStr = str
			best = c
		}
	}
	return best
}

func lowestWinningCard(list []cards.Card, leadSuit cards.Suit, bestStr int) *cards.Card {
	winnerIdx := -1
	winnerStr := 999
	for i, c := range list {
		str := CardStrength(c, leadSuit)
		if str > bestStr && str < winnerStr {
			winnerStr = str
			winnerIdx = i
		}
	}
	if winnerIdx >= 0 {
		c := list[winnerIdx]
		return &c
	}
	return nil
}

func highestCardUnder(list []cards.Card, leadSuit cards.Suit, bestStr int) cards.Card {
	duckIdx := -1
	duckStr := -1
	for i, c := range list {
		str := CardStrength(c, leadSuit)
		if str < bestStr && (str > duckStr || (str == duckStr && c.Rank > list[duckIdx].Rank)) {
			duckStr = str
			duckIdx = i
		}
	}
	if duckIdx >= 0 {
		return list[duckIdx]
	}
	return weakestCard(list, leadSuit)
}
