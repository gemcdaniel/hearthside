package backgammon

import (
	"errors"
	"math/rand/v2"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction chooses the next legal action for the bot seat.
func ComputeBotAction(state *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if err := validateState(state); err != nil {
		return Action{}, err
	}
	if state.Phase == PhaseFinished || state.Phase == PhaseGameOver {
		return Action{}, errors.New("game not active")
	}
	if seatIndex != state.Turn {
		return Action{}, errors.New("not bot turn")
	}

	switch state.Phase {
	case PhaseRolling:
		return Action{Type: ActionRoll}, nil

	case PhaseCubeResponse:
		pips := state.PipCounts
		myPip := pips[seatIndex]
		oppPip := pips[1-seatIndex]
		// Accept unless trailing badly in the race.
		if myPip <= oppPip+18 || state.CubeValue >= 4 {
			return Action{Type: ActionAcceptDouble}, nil
		}
		return Action{Type: ActionDropDouble}, nil

	case PhaseMoving:
		legal := LegalSteps(state)
		if len(legal) == 0 {
			return Action{Type: ActionConfirmTurn}, nil
		}
		rng := rand.New(rand.NewPCG(state.Seed^uint64(seatIndex)*193, uint64(state.MoveCount+state.RollSeq+1)*0x9e3779b97f4a7c15))
		if cfg.Difficulty == cards.DifficultyEasy {
			st := legal[rng.IntN(len(legal))]
			return Action{Type: ActionMove, From: st.From, To: st.To, Die: st.Die}, nil
		}

		if cfg.Difficulty == cards.DifficultyMedium {
			best := legal[0]
			bestScore := -1_000_000
			for _, st := range legal {
				np, nb, nbo, hit := applyStepRaw(state.Points, state.Bar, state.BorneOff, seatIndex, st)
				score := evalBoard(np, nb, nbo, seatIndex, false)
				if hit {
					score += 45
				}
				if st.To == BearOffTo {
					score += 30
				}
				score += rng.IntN(5)
				if score > bestScore {
					bestScore = score
					best = st
				}
			}
			return Action{Type: ActionMove, From: best.From, To: best.To, Die: best.Die}, nil
		}

		// Hard: evaluate full maximal turn sequences and take the first step of the best sequence.
		seqs := GenerateValidTurnSequences(state.Points, state.Bar, state.BorneOff, seatIndex, state.RemainingDice)
		if len(seqs) == 0 {
			return Action{Type: ActionConfirmTurn}, nil
		}
		bestSeq := seqs[0]
		bestScore := -1_000_000_000
		limit := len(seqs)
		if limit > 120 {
			limit = 120
		}
		for i := 0; i < limit; i++ {
			seq := seqs[i]
			p, b, bo := state.Points, state.Bar, state.BorneOff
			hits := 0
			for _, st := range seq {
				var hit bool
				p, b, bo, hit = applyStepRaw(p, b, bo, seatIndex, st)
				if hit {
					hits++
				}
			}
			score := evalBoard(p, b, bo, seatIndex, true) + hits*38
			if score > bestScore {
				bestScore = score
				bestSeq = seq
			}
		}
		first := bestSeq[0]
		return Action{Type: ActionMove, From: first.From, To: first.To, Die: first.Die}, nil
	}

	return Action{}, errors.New("unsupported phase")
}

func evalBoard(points [24]int, bar [2]int, borneOff [2]int, seat int, deep bool) int {
	pips := ComputePipCounts(points, bar)
	myPip := pips[seat]
	oppPip := pips[1-seat]
	score := (oppPip - myPip) * 2
	score += (borneOff[seat] - borneOff[1-seat]) * 26
	score += bar[1-seat] * 55
	score -= bar[seat] * 60

	sgn := signFor(seat)
	consecutiveMade := 0
	maxPrime := 0
	for i := 0; i < 24; i++ {
		cnt := points[i] * sgn
		if cnt >= 2 {
			score += 14
			consecutiveMade++
			if consecutiveMade > maxPrime {
				maxPrime = consecutiveMade
			}
			// Bonus for made home-board points to trap opponent on bar.
			if deep && ((seat == 0 && i <= 5) || (seat == 1 && i >= 18)) {
				score += 12
			}
		} else {
			consecutiveMade = 0
			if cnt == 1 {
				// Penalize exposed blots more heavily in own home/outer board.
				penalty := 12
				if deep && ((seat == 0 && i >= 6 && i <= 17) || (seat == 1 && i >= 6 && i <= 17)) {
					penalty = 20
				}
				score -= penalty
			}
		}
	}
	if deep && maxPrime >= 3 {
		score += maxPrime * 10
	}
	return score
}
