package hearts

import (
	"errors"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction chooses a legal Hearts action for seatIndex scaled by cfg.
func ComputeBotAction(s *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if s == nil {
		return Action{}, errors.New("missing hearts state")
	}
	if seatIndex < 0 || seatIndex >= len(s.Seats) {
		return Action{}, errors.New("invalid seat index")
	}

	rng := cards.NewRNG(s.RNGState ^ uint64(s.TurnCount+1)*0x9e3779b97f4a7c15 ^ uint64(seatIndex+1)*0xbf58476d1ce4e5b9)

	switch s.Phase {
	case PhasePassing:
		if s.PassSubmitted[seatIndex] {
			return Action{}, errors.New("pass already submitted")
		}
		picks := choosePassCards(s.Hands[seatIndex], cfg, rng)
		return Action{Kind: ActionSubmitPass, Cards: picks}, nil
	case PhasePlaying:
		legal := LegalCards(s, seatIndex)
		if len(legal) == 0 {
			return Action{}, errors.New("no legal cards to play")
		}
		chosen := choosePlayCard(s, seatIndex, legal, cfg, rng)
		c := chosen
		return Action{Kind: ActionPlayCard, Card: &c}, nil
	case PhaseHandSummary:
		return Action{Kind: ActionNextHand}, nil
	default:
		return Action{}, errors.New("game already finished")
	}
}

func choosePassCards(hand []cards.Card, cfg cards.BotConfig, rng *cards.RNG) []cards.Card {
	if len(hand) <= passCardCount {
		return cloneCards(hand)
	}

	// Easy: pick 3 high cards with some randomness.
	if cfg.Difficulty == cards.DifficultyEasy {
		pool := cloneCards(hand)
		sort.Slice(pool, func(i, j int) bool {
			return pool[i].Rank > pool[j].Rank
		})
		top := min(6, len(pool))
		candidates := pool[:top]
		for i := len(candidates) - 1; i > 0; i-- {
			j := rng.Intn(i + 1)
			candidates[i], candidates[j] = candidates[j], candidates[i]
		}
		return cloneCards(candidates[:passCardCount])
	}

	spadeCount := countSuit(hand, cards.Spades)
	heartCount := countSuit(hand, cards.Hearts)
	clubCount := countSuit(hand, cards.Clubs)
	diamondCount := countSuit(hand, cards.Diamonds)

	// Hard bots with high aggression/risk may keep high Hearts & Spades to shoot the moon.
	tryMoon := cfg.Difficulty == cards.DifficultyHard &&
		(cfg.Traits.Aggression >= 0.65 || cfg.Traits.RiskTolerance >= 0.65) &&
		isMoonCandidateHand(hand, heartCount)

	scored := make([]struct {
		card  cards.Card
		score float64
	}, len(hand))

	for i, c := range hand {
		score := float64(c.Rank)
		if tryMoon {
			// Pass low non-heart cards to protect a moon attempt.
			if c.Suit == cards.Hearts || c.Rank >= cards.Queen {
				score -= 20
			} else {
				score += float64(cards.Ace - c.Rank)
			}
		} else {
			if c == queenOfSpades {
				score += 100
			} else if c.Suit == cards.Spades && (c.Rank == cards.Ace || c.Rank == cards.King) {
				if spadeCount <= 3 {
					score += 45
				} else {
					score += 12
				}
			} else if c.Suit == cards.Hearts {
				score += 18 + float64(c.Rank)*0.8
			} else if c.Suit == cards.Clubs && clubCount <= 2 && c != twoOfClubs {
				score += 20
			} else if c.Suit == cards.Diamonds && diamondCount <= 2 {
				score += 20
			}
			// Keep 2♣ out of pass if possible unless trying to void.
			if c == twoOfClubs {
				score -= 10
			}
		}
		scored[i] = struct {
			card  cards.Card
			score float64
		}{card: c, score: score + float64(rng.Intn(100))/500.0}
	}

	sort.Slice(scored, func(i, j int) bool {
		return scored[i].score > scored[j].score
	})

	out := make([]cards.Card, passCardCount)
	for i := range passCardCount {
		out[i] = scored[i].card
	}
	return out
}

func isMoonCandidateHand(hand []cards.Card, heartCount int) bool {
	if heartCount < 5 {
		return false
	}
	highHearts := 0
	hasSpadeControl := false
	for _, c := range hand {
		if c.Suit == cards.Hearts && c.Rank >= cards.Jack {
			highHearts++
		}
		if c.Suit == cards.Spades && c.Rank >= cards.Queen {
			hasSpadeControl = true
		}
	}
	return highHearts >= 3 || (highHearts >= 2 && hasSpadeControl)
}

func choosePlayCard(s *GameState, seatIndex int, legal []cards.Card, cfg cards.BotConfig, rng *cards.RNG) cards.Card {
	if len(legal) == 1 {
		return legal[0]
	}

	// Easy: random legal card, avoiding playing Q♠ when it would win if possible.
	if cfg.Difficulty == cards.DifficultyEasy {
		filtered := make([]cards.Card, 0, len(legal))
		for _, c := range legal {
			if c == queenOfSpades && len(s.CurrentTrick.Cards) > 0 && s.CurrentTrick.LeadSuit == cards.Spades {
				if c.Rank > highestLeadRank(s.CurrentTrick) {
					continue
				}
			}
			filtered = append(filtered, c)
		}
		if len(filtered) > 0 {
			return filtered[rng.Intn(len(filtered))]
		}
		return legal[rng.Intn(len(legal))]
	}

	queenPlayed := hasCardPlayed(s.PlayedCards, queenOfSpades)
	leading := len(s.CurrentTrick.Cards) == 0

	// Hard bot: check if an opponent is threatening to shoot the moon.
	blockMoon := false
	if cfg.Difficulty == cards.DifficultyHard {
		blockMoon = shouldBlockMoon(s, seatIndex)
	}

	// When leading.
	if leading {
		return chooseLeadCard(legal, queenPlayed, blockMoon, cfg, rng)
	}

	leadSuit := s.CurrentTrick.LeadSuit
	highLead := highestLeadRank(s.CurrentTrick)
	followingSuit := legal[0].Suit == leadSuit

	// Void in lead suit: dump Q♠, then highest Heart, then highest off-suit card.
	if !followingSuit {
		if indexOfCard(legal, queenOfSpades) >= 0 {
			return queenOfSpades
		}
		bestHeartIdx := -1
		for i, c := range legal {
			if c.Suit == cards.Hearts {
				if bestHeartIdx < 0 || c.Rank > legal[bestHeartIdx].Rank {
					bestHeartIdx = i
				}
			}
		}
		if bestHeartIdx >= 0 && !blockMoon {
			return legal[bestHeartIdx]
		}
		// Dump highest remaining card (prefer spades A/K if queen is still out).
		bestIdx := 0
		bestScore := -1
		for i, c := range legal {
			sc := int(c.Rank)
			if !queenPlayed && c.Suit == cards.Spades && c.Rank > cards.Queen {
				sc += 20
			}
			if sc > bestScore {
				bestScore = sc
				bestIdx = i
			}
		}
		return legal[bestIdx]
	}

	// Following lead suit.
	// If blocking a moon shooter on a point trick, try to win it with a high card.
	trickPts := trickCurrentPoints(s.CurrentTrick)
	if blockMoon && trickPts > 0 {
		return highestCard(legal)
	}

	// Try to duck under highLead with the highest safe card.
	bestDuckIdx := -1
	for i, c := range legal {
		if c.Rank < highLead {
			if bestDuckIdx < 0 || c.Rank > legal[bestDuckIdx].Rank {
				bestDuckIdx = i
			}
		}
	}
	if bestDuckIdx >= 0 {
		// If we're on a clean trick as Hard bot and can duck, always take the safe duck.
		return legal[bestDuckIdx]
	}

	// Must win trick or play over highLead: if last seat and no points, play highest to dump it cleanly;
	// otherwise avoid Q♠ if another card exists.
	lastSeat := len(s.CurrentTrick.Cards) == numSeats-1
	if lastSeat && trickPts == 0 && !hasCardPlayed(s.PlayedCards, queenOfSpades) {
		safe := make([]cards.Card, 0, len(legal))
		for _, c := range legal {
			if c != queenOfSpades {
				safe = append(safe, c)
			}
		}
		if len(safe) > 0 {
			return highestCard(safe)
		}
	}

	// Otherwise play lowest legal card (avoiding Q♠ if possible).
	nonQueen := make([]cards.Card, 0, len(legal))
	for _, c := range legal {
		if c != queenOfSpades {
			nonQueen = append(nonQueen, c)
		}
	}
	if len(nonQueen) > 0 {
		return lowestCard(nonQueen)
	}
	return legal[0]
}

func chooseLeadCard(legal []cards.Card, queenPlayed, blockMoon bool, cfg cards.BotConfig, rng *cards.RNG) cards.Card {
	// Hard bot: flush out Q♠ with a low spade when safe.
	if cfg.Difficulty == cards.DifficultyHard && !queenPlayed && !blockMoon {
		var lowSpades []cards.Card
		for _, c := range legal {
			if c.Suit == cards.Spades && c.Rank < cards.Queen {
				lowSpades = append(lowSpades, c)
			}
		}
		if len(lowSpades) > 0 && rng.Intn(100) < 40 {
			return lowestCard(lowSpades)
		}
	}

	// Avoid leading A♠, K♠, or Q♠ while Q♠ is still out.
	safe := make([]cards.Card, 0, len(legal))
	for _, c := range legal {
		if !queenPlayed && c.Suit == cards.Spades && c.Rank >= cards.Queen {
			continue
		}
		safe = append(safe, c)
	}
	if len(safe) == 0 {
		safe = legal
	}
	if blockMoon {
		return highestCard(safe)
	}
	return lowestCard(safe)
}

func shouldBlockMoon(s *GameState, viewerSeat int) bool {
	threatSeat := -1
	nonZeroCount := 0
	for i, pts := range s.HandPoints {
		if pts > 0 {
			nonZeroCount++
			if i != viewerSeat && pts >= 13 {
				threatSeat = i
			}
		}
	}
	return threatSeat >= 0 && nonZeroCount == 1
}

func countSuit(hand []cards.Card, suit cards.Suit) int {
	n := 0
	for _, c := range hand {
		if c.Suit == suit {
			n++
		}
	}
	return n
}

func hasCardPlayed(played []cards.Card, target cards.Card) bool {
	for _, c := range played {
		if c == target {
			return true
		}
	}
	return false
}

func highestLeadRank(t Trick) cards.Rank {
	var best cards.Rank
	for _, tp := range t.Cards {
		if tp.Card.Suit == t.LeadSuit && tp.Card.Rank > best {
			best = tp.Card.Rank
		}
	}
	return best
}

func trickCurrentPoints(t Trick) int {
	pts := 0
	for _, tp := range t.Cards {
		pts += CardPoints(tp.Card)
	}
	return pts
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

func highestCard(list []cards.Card) cards.Card {
	best := list[0]
	for _, c := range list[1:] {
		if c.Rank > best.Rank {
			best = c
		}
	}
	return best
}
