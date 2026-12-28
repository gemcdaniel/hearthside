package cribbage

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction chooses a legal Cribbage action for seatIndex tuned by difficulty.
func ComputeBotAction(g *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if err := validateState(g); err != nil {
		return Action{}, err
	}
	if seatIndex < 0 || seatIndex >= len(g.Seats) {
		return Action{}, errors.New("invalid seat index")
	}
	if g.Phase != PhaseCribDiscard && seatIndex != g.Turn {
		return Action{}, errors.New("not bot's turn")
	}

	switch g.Phase {
	case PhaseCribDiscard:
		hand := g.Hands[seatIndex]
		need := g.DiscardCount()
		discards := chooseBotDiscards(g, seatIndex, hand, need, cfg.Difficulty)
		return Action{Type: ActionDiscardCrib, Cards: discards}, nil

	case PhaseCutStarter:
		return Action{Type: ActionCutStarter}, nil

	case PhasePegging:
		playable := make([]cards.Card, 0, len(g.PegHands[seatIndex]))
		for _, c := range g.PegHands[seatIndex] {
			if g.PegCount+PipValue(c) <= 31 {
				playable = append(playable, c)
			}
		}
		if len(playable) == 0 {
			return Action{Type: ActionGo}, nil
		}
		best := chooseBotPegCard(g, playable, cfg.Difficulty)
		return Action{Type: ActionPlayCard, Card: &best}, nil

	case PhaseShowNonDeal, PhaseShowDealer, PhaseShowCrib:
		if g.Options.Muggins && g.CurrentShow != nil && g.CurrentShow.ClaimedPoints == nil {
			pts := g.CurrentShow.Score.Total
			if cfg.Difficulty == cards.DifficultyEasy && pts > 2 {
				pts -= 2
			}
			return Action{Type: ActionClaimScore, ClaimPoints: &pts}, nil
		}
		return Action{Type: ActionAckShow}, nil

	case PhaseHandSummary:
		return Action{Type: ActionNextHand}, nil

	default:
		return Action{}, errors.New("no bot action available in current phase")
	}
}

func chooseBotDiscards(g *GameState, seatIndex int, hand []cards.Card, need int, diff cards.Difficulty) []cards.Card {
	if need <= 0 || len(hand) <= need {
		return cloneCards(hand)
	}
	if diff == cards.DifficultyEasy {
		return cloneCards(hand[:need])
	}

	myCrib := g.LaneForSeat(seatIndex) == g.LaneForSeat(g.Dealer)
	bestScore := -1e9
	bestDiscards := cloneCards(hand[:need])

	evaluate := func(keep []cards.Card, disc []cards.Card) float64 {
		// Average hand score across a fast representative sample of remaining ranks for speed in WASM.
		total := 0.0
		count := 0.0
		used := make(map[cards.Card]bool, len(hand))
		for _, c := range hand {
			used[c] = true
		}
		if diff == cards.DifficultyHard {
			// Full exact evaluation over all 46/47 unseen cards!
			for _, starter := range cards.StandardDeck() {
				if used[starter] {
					continue
				}
				total += float64(ScoreHand(keep, starter, false).Total)
				count += 1.0
			}
		} else {
			// Medium: sample 1 card per rank.
			for r := cards.Two; r <= cards.Ace; r++ {
				for _, s := range []cards.Suit{cards.Clubs, cards.Diamonds, cards.Hearts, cards.Spades} {
					cand := cards.Card{Rank: r, Suit: s}
					if !used[cand] {
						total += float64(ScoreHand(keep, cand, false).Total)
						count += 1.0
						break
					}
				}
			}
		}
		ev := 0.0
		if count > 0 {
			ev = total / count
		}
		cribBias := estimateCribValue(disc)
		if myCrib {
			ev += cribBias
		} else {
			ev -= cribBias
		}
		return ev
	}

	if need == 1 {
		for i := 0; i < len(hand); i++ {
			keep := make([]cards.Card, 0, len(hand)-1)
			for j := 0; j < len(hand); j++ {
				if j != i {
					keep = append(keep, hand[j])
				}
			}
			disc := []cards.Card{hand[i]}
			if sc := evaluate(keep, disc); sc > bestScore {
				bestScore = sc
				bestDiscards = disc
			}
		}
		return bestDiscards
	}

	// need == 2 (2-player Cribbage: 15 combos).
	for i := 0; i < len(hand); i++ {
		for j := i + 1; j < len(hand); j++ {
			keep := make([]cards.Card, 0, len(hand)-2)
			for k := 0; k < len(hand); k++ {
				if k != i && k != j {
					keep = append(keep, hand[k])
				}
			}
			disc := []cards.Card{hand[i], hand[j]}
			if sc := evaluate(keep, disc); sc > bestScore {
				bestScore = sc
				bestDiscards = disc
			}
		}
	}
	return bestDiscards
}

func estimateCribValue(disc []cards.Card) float64 {
	val := 0.0
	for _, c := range disc {
		if c.Rank == cards.Five {
			val += 2.2
		} else if c.Rank == cards.Jack {
			val += 0.4
		} else if PipValue(c) == 10 {
			val += 0.35
		}
	}
	if len(disc) == 2 {
		a, b := disc[0], disc[1]
		if a.Rank == b.Rank {
			val += 2.4
		}
		if PipValue(a)+PipValue(b) == 15 {
			val += 2.5
		}
		diff := RunRank(a) - RunRank(b)
		if diff < 0 {
			diff = -diff
		}
		switch diff {
		case 1:
			val += 1.4
		case 2:
			val += 0.6
		}
		if a.Suit == b.Suit {
			val += 0.3
		}
	}
	return val
}

func chooseBotPegCard(g *GameState, playable []cards.Card, diff cards.Difficulty) cards.Card {
	if diff == cards.DifficultyEasy {
		return playable[0]
	}

	best := playable[0]
	bestScore := -1e9
	for _, c := range playable {
		newCount := g.PegCount + PipValue(c)
		seq := append(cloneCards(g.PegSeq), c)
		items := ScorePeggingPlay(seq, newCount)
		sc := 0.0
		for _, it := range items {
			sc += float64(it.Points) * 3.0
		}
		if diff == cards.DifficultyHard {
			// Avoid leading 5 or leaving count at 5, 21 (sets up 15/31 for opponent).
			if g.PegCount == 0 && c.Rank == cards.Five {
				sc -= 3.5
			}
			if g.PegCount == 0 && PipValue(c) <= 4 {
				sc += 1.2
			}
			if newCount == 5 || newCount == 21 {
				sc -= 2.5
			}
			// Slightly prefer keeping lower cards for flexible Go/31 endings.
			sc += float64(PipValue(c)) * 0.08
		}
		if sc > bestScore {
			bestScore = sc
			best = c
		}
	}
	return best
}
