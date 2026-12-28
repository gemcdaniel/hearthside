package mancala

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	hardSearchDepth = 7
	winBonus        = 10000
)

// ComputeBotAction chooses a legal sowing pit based on difficulty.
func ComputeBotAction(state *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if err := validateState(state); err != nil {
		return Action{}, err
	}
	if state.Phase != PhasePlaying {
		return Action{}, errors.New("game already finished")
	}
	if seatIndex != state.Turn {
		return Action{}, errors.New("not bot turn")
	}
	legal := LegalPits(state, seatIndex)
	if len(legal) == 0 {
		return Action{}, errors.New("no legal moves")
	}
	rng := makeRNG(state, uint64(seatIndex)*131+17)

	switch cfg.Difficulty {
	case cards.DifficultyEasy:
		return Action{Type: ActionSow, Pit: legal[rng.IntN(len(legal))]}, nil

	case cards.DifficultyMedium:
		bestPit := legal[0]
		bestScore := -1_000_000
		for _, pit := range legal {
			np, _, extra, _, captured, finished := applySowRaw(state.Pits, seatIndex, pit, state.Options.CaptureRule)
			score := (np[ownStore(seatIndex)] - state.Pits[ownStore(seatIndex)]) * 10
			if extra {
				score += 45
			}
			if captured > 0 {
				score += captured * 12
			}
			if finished {
				diff := np[ownStore(seatIndex)] - np[oppStore(seatIndex)]
				if diff > 0 {
					score += 500
				} else if diff < 0 {
					score -= 500
				}
			}
			// Small tie-break noise so games feel varied.
			score += rng.IntN(4)
			if score > bestScore {
				bestScore = score
				bestPit = pit
			}
		}
		return Action{Type: ActionSow, Pit: bestPit}, nil

	default:
		bestPit := legal[0]
		bestVal := -1_000_000_000
		alpha := -1_000_000_000
		beta := 1_000_000_000
		// Order pits closer to store first to hit extra turns early for tighter alpha-beta pruning.
		ordered := make([]int, len(legal))
		for i := range legal {
			ordered[i] = legal[len(legal)-1-i]
		}
		for _, pit := range ordered {
			np, _, extra, _, _, finished := applySowRaw(state.Pits, seatIndex, pit, state.Options.CaptureRule)
			var val int
			if finished {
				val = evalTerminal(np, seatIndex)
			} else {
				nextTurn := 1 - seatIndex
				if extra {
					nextTurn = seatIndex
				}
				val = alphaBeta(np, nextTurn, seatIndex, hardSearchDepth-1, alpha, beta, state.Options.CaptureRule)
			}
			if val > bestVal {
				bestVal = val
				bestPit = pit
			}
			if val > alpha {
				alpha = val
			}
		}
		return Action{Type: ActionSow, Pit: bestPit}, nil
	}
}

func evalTerminal(pits [14]int, maxSeat int) int {
	diff := pits[ownStore(maxSeat)] - pits[oppStore(maxSeat)]
	if diff > 0 {
		return winBonus + diff*10
	}
	if diff < 0 {
		return -winBonus + diff*10
	}
	return 0
}

func evalHeuristic(pits [14]int, maxSeat int) int {
	myStore := pits[ownStore(maxSeat)]
	opStore := pits[oppStore(maxSeat)]
	mySide := 0
	opSide := 0
	myStart := 0
	opStart := 7
	if maxSeat == 1 {
		myStart = 7
		opStart = 0
	}
	extraThreat := 0
	for i := 0; i < 6; i++ {
		ms := pits[myStart+i]
		os := pits[opStart+i]
		mySide += ms
		opSide += os
		// Reward pits aligned for an immediate extra turn.
		if ms == 6-i {
			extraThreat += 3
		}
	}
	return (myStore-opStore)*16 + (mySide-opSide)*2 + extraThreat
}

func legalPitsRaw(pits [14]int, seat int) []int {
	start := 0
	if seat == 1 {
		start = 7
	}
	out := make([]int, 0, 6)
	for i := 5; i >= 0; i-- {
		if pits[start+i] > 0 {
			out = append(out, start+i)
		}
	}
	return out
}

func alphaBeta(pits [14]int, turn, maxSeat, depth, alpha, beta int, captureRule bool) int {
	if depth <= 0 {
		return evalHeuristic(pits, maxSeat)
	}
	legal := legalPitsRaw(pits, turn)
	if len(legal) == 0 {
		return evalTerminal(pits, maxSeat)
	}
	maximizing := turn == maxSeat
	if maximizing {
		best := -1_000_000_000
		for _, pit := range legal {
			np, _, extra, _, _, finished := applySowRaw(pits, turn, pit, captureRule)
			var val int
			if finished {
				val = evalTerminal(np, maxSeat)
			} else {
				nextTurn := 1 - turn
				if extra {
					nextTurn = turn
				}
				val = alphaBeta(np, nextTurn, maxSeat, depth-1, alpha, beta, captureRule)
			}
			if val > best {
				best = val
			}
			if val > alpha {
				alpha = val
			}
			if beta <= alpha {
				break
			}
		}
		return best
	}
	best := 1_000_000_000
	for _, pit := range legal {
		np, _, extra, _, _, finished := applySowRaw(pits, turn, pit, captureRule)
		var val int
		if finished {
			val = evalTerminal(np, maxSeat)
		} else {
			nextTurn := 1 - turn
			if extra {
				nextTurn = turn
			}
			val = alphaBeta(np, nextTurn, maxSeat, depth-1, alpha, beta, captureRule)
		}
		if val < best {
			best = val
		}
		if val < beta {
			beta = val
		}
		if beta <= alpha {
			break
		}
	}
	return best
}
