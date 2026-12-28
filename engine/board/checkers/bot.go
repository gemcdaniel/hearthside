package checkers

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction selects a legal Checkers move tuned by difficulty.
func ComputeBotAction(g *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if g == nil {
		return Action{}, errors.New("nil game state")
	}
	if g.Phase != PhasePlaying {
		return Action{}, errors.New("game is already finished")
	}
	legal := LegalMoves(g.Board, seatIndex, g.Options)
	if len(legal) == 0 {
		return Action{}, errors.New("no legal moves available")
	}
	rng := cards.NewRNG(g.Seed ^ uint64(g.ActionSeq+1)*0x9e3779b97f4a7c15 ^ uint64(seatIndex+5)*19)

	switch cfg.Difficulty {
	case cards.DifficultyEasy:
		chosen := legal[rng.Intn(len(legal))]
		return Action{Type: "move", Path: chosen.Path}, nil

	case cards.DifficultyMedium:
		best := legal[0]
		bestVal := -1_000_000_000
		alpha, beta := -1_000_000_000, 1_000_000_000
		for _, mv := range legal {
			next := applyMoveToBoard(g.Board, seatIndex, mv)
			val := alphaBeta(next, g.Options, 1, alpha, beta, false, seatIndex)
			val += rng.Intn(3)
			if val > bestVal {
				bestVal = val
				best = mv
			}
		}
		return Action{Type: "move", Path: best.Path}, nil

	default: // Hard: alpha-beta depth 5.
		best := legal[0]
		bestVal := -1_000_000_000
		alpha, beta := -1_000_000_000, 1_000_000_000
		for _, mv := range legal {
			next := applyMoveToBoard(g.Board, seatIndex, mv)
			val := alphaBeta(next, g.Options, 4, alpha, beta, false, seatIndex)
			if val > bestVal {
				bestVal = val
				best = mv
			}
			if val > alpha {
				alpha = val
			}
		}
		return Action{Type: "move", Path: best.Path}, nil
	}
}

func alphaBeta(board []int, opts Options, depth, alpha, beta int, maximizing bool, rootSeat int) int {
	turn := rootSeat
	if !maximizing {
		turn = 1 - rootSeat
	}
	moves := LegalMoves(board, turn, opts)
	if len(moves) == 0 {
		if turn == rootSeat {
			return -100_000 - depth
		}
		return 100_000 + depth
	}
	if depth == 0 {
		return evaluateBoard(board, rootSeat, opts)
	}
	if maximizing {
		best := -1_000_000_000
		for _, mv := range moves {
			next := applyMoveToBoard(board, turn, mv)
			v := alphaBeta(next, opts, depth-1, alpha, beta, false, rootSeat)
			if v > best {
				best = v
			}
			if v > alpha {
				alpha = v
			}
			if beta <= alpha {
				break
			}
		}
		return best
	}
	best := 1_000_000_000
	for _, mv := range moves {
		next := applyMoveToBoard(board, turn, mv)
		v := alphaBeta(next, opts, depth-1, alpha, beta, true, rootSeat)
		if v < best {
			best = v
		}
		if v < beta {
			beta = v
		}
		if beta <= alpha {
			break
		}
	}
	return best
}

func evaluateBoard(board []int, rootSeat int, opts Options) int {
	score := 0
	opp := 1 - rootSeat
	for r := 0; r < BoardSize; r++ {
		for c := 0; c < BoardSize; c++ {
			p := board[r*BoardSize+c]
			if p == Empty {
				continue
			}
			owner := pieceOwner(p)
			val := 100
			if isKing(p) {
				val = 175
			} else {
				// Reward advancing men toward king row.
				if owner == 0 {
					val += (7 - r) * 4
					if r == 7 {
						val += 12 // back-row defense
					}
				} else {
					val += r * 4
					if r == 0 {
						val += 12
					}
				}
			}
			// Center control bonus.
			if r >= 2 && r <= 5 && c >= 2 && c <= 5 {
				val += 8
			}
			if owner == rootSeat {
				score += val
			} else {
				score -= val
			}
		}
	}
	myMob := len(LegalMoves(board, rootSeat, opts))
	oppMob := len(LegalMoves(board, opp, opts))
	score += (myMob - oppMob) * 2
	return score
}
