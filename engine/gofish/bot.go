package gofish

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction chooses a legal Go Fish AskAction blending cfg.Difficulty
// memory accuracy with cfg.Traits personality weights (D65, D67).
func ComputeBotAction(state *GameState, seatIndex int, cfg cards.BotConfig) (AskAction, error) {
	if state == nil || state.Status != StatusPlaying {
		return AskAction{}, errors.New("game is not in playing state")
	}
	if seatIndex != state.ActiveSeatIndex {
		return AskAction{}, errors.New("not bot's turn")
	}

	moves := LegalActions(state, seatIndex)
	if len(moves.Actions) == 0 {
		return AskAction{}, errors.New("no legal moves available")
	}

	rng := cards.NewRNG(state.RNGState ^ uint64(state.TurnCount*37+seatIndex+1))
	switch cfg.Difficulty {
	case cards.DifficultyEasy:
		return moves.Actions[rng.Intn(len(moves.Actions))], nil
	case cards.DifficultyHard:
		return chooseHardAction(state, seatIndex, moves, cfg, rng), nil
	default:
		return chooseMediumAction(state, seatIndex, moves, rng), nil
	}
}

func chooseMediumAction(state *GameState, seatIndex int, moves LegalMoves, rng *cards.RNG) AskAction {
	counts := cards.CountByRank(state.Hands[seatIndex])
	windowStart := len(state.AskHistory) - 4
	if windowStart < 0 {
		windowStart = 0
	}
	recent := state.AskHistory[windowStart:]

	// First check if a recent asker asked for a rank we hold.
	for i := len(recent) - 1; i >= 0; i-- {
		rec := recent[i]
		if rec.AskerSeat == seatIndex || counts[rec.Rank] == 0 {
			continue
		}
		if len(state.Hands[rec.AskerSeat]) > 0 {
			return AskAction{TargetSeat: rec.AskerSeat, Rank: rec.Rank}
		}
	}

	// Otherwise favor ranks we already hold 2-3 of with a random eligible target.
	bestCount := 0
	bestRanks := make([]cards.Rank, 0)
	for _, r := range moves.Ranks {
		c := counts[r]
		if c > bestCount {
			bestCount = c
			bestRanks = []cards.Rank{r}
		} else if c == bestCount {
			bestRanks = append(bestRanks, r)
		}
	}
	chosenRank := bestRanks[rng.Intn(len(bestRanks))]
	chosenTarget := moves.TargetSeats[rng.Intn(len(moves.TargetSeats))]
	return AskAction{TargetSeat: chosenTarget, Rank: chosenRank}
}

func chooseHardAction(state *GameState, seatIndex int, moves LegalMoves, cfg cards.BotConfig, rng *cards.RNG) AskAction {
	// Occasional bluff/mix-up proportional to WildcardBias.
	if len(moves.Actions) > 1 && rng.Float64() < cfg.Traits.WildcardBias*0.18 {
		return moves.Actions[rng.Intn(len(moves.Actions))]
	}

	counts := cards.CountByRank(state.Hands[seatIndex])
	// Build memory of who likely holds each rank, scaled by MemoryAccuracy.
	knownHold := make(map[int]map[cards.Rank]float64)
	for _, rec := range state.AskHistory {
		if rng.Float64() > cfg.MemoryAccuracy {
			continue
		}
		if knownHold[rec.AskerSeat] == nil {
			knownHold[rec.AskerSeat] = make(map[cards.Rank]float64)
		}
		if knownHold[rec.TargetSeat] == nil {
			knownHold[rec.TargetSeat] = make(map[cards.Rank]float64)
		}
		// Asking for a rank reveals the asker held it at that time.
		knownHold[rec.AskerSeat][rec.Rank] += 1.0
		if rec.Hit {
			// Target surrendered all cards of that rank.
			knownHold[rec.TargetSeat][rec.Rank] = 0
		} else {
			knownHold[rec.TargetSeat][rec.Rank] -= 0.5
		}
	}

	leaderSeat := findBookLeader(state, seatIndex)

	bestAction := moves.Actions[0]
	bestScore := -1e9
	for _, act := range moves.Actions {
		holdCount := counts[act.Rank]
		score := float64(holdCount) * 3.0
		if holdCount == 3 {
			score += 5.0
		}
		if mem := knownHold[act.TargetSeat][act.Rank]; mem > 0 {
			score += mem * 6.0
		} else if mem < 0 {
			score -= 2.5
		}
		if act.TargetSeat == leaderSeat {
			score += cfg.Traits.Aggression * 2.5
		}
		score += rng.Float64() * 0.25
		if score > bestScore {
			bestScore = score
			bestAction = act
		}
	}
	return bestAction
}

func findBookLeader(state *GameState, excludeSeat int) int {
	bestSeat := -1
	bestBooks := -1
	for i, b := range state.Books {
		if i == excludeSeat || len(state.Hands[i]) == 0 {
			continue
		}
		if len(b) > bestBooks {
			bestBooks = len(b)
			bestSeat = i
		}
	}
	return bestSeat
}
