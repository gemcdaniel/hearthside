package checkers

import (
	"errors"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const maxBotNodes = 40_000

func orderMoves(moves []Move) {
	sort.SliceStable(moves, func(i, j int) bool {
		if len(moves[i].Captured) != len(moves[j].Captured) {
			return len(moves[i].Captured) > len(moves[j].Captured)
		}
		if moves[i].Promotes != moves[j].Promotes {
			return moves[i].Promotes
		}
		return false
	})
}

// ComputeBotAction selects a legal Checkers move tuned by difficulty.
func ComputeBotAction(g *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if err := validateState(g); err != nil {
		return Action{}, err
	}
	if g.Phase != PhasePlaying {
		return Action{}, errors.New("game is already finished")
	}
	if seatIndex != g.Turn {
		return Action{}, errors.New("not bot's turn")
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
		orderMoves(legal)
		best := legal[0]
		bestVal := -1_000_000_000
		alpha, beta := -1_000_000_000, 1_000_000_000
		nodes := 0
		for _, mv := range legal {
			next := applyMoveToBoard(g.Board, seatIndex, mv)
			val := alphaBeta(next, g.Options, 1, alpha, beta, false, seatIndex, &nodes)
			val += rng.Intn(3)
			if val > bestVal {
				bestVal = val
				best = mv
			}
		}
		return Action{Type: "move", Path: best.Path}, nil

	default: // Hard: alpha-beta depth 5 with move ordering and node cap.
		orderMoves(legal)
		best := legal[0]
		bestVal := -1_000_000_000
		alpha, beta := -1_000_000_000, 1_000_000_000
		nodes := 0
		for _, mv := range legal {
			next := applyMoveToBoard(g.Board, seatIndex, mv)
			val := alphaBeta(next, g.Options, 4, alpha, beta, false, seatIndex, &nodes)
			if val > bestVal {
				bestVal = val
				best = mv
			}
			if val > alpha {
				alpha = val
			}
			if nodes >= maxBotNodes {
				break
			}
		}
		return Action{Type: "move", Path: best.Path}, nil
	}
}

func alphaBeta(board []int, opts Options, depth, alpha, beta int, maximizing bool, rootSeat int, nodes *int) int {
	*nodes++
	turn := rootSeat
	if !maximizing {
		turn = 1 - rootSeat
	}
	if depth == 0 || *nodes >= maxBotNodes {
		myMob := len(LegalMoves(board, rootSeat, opts))
		oppMob := len(LegalMoves(board, 1-rootSeat, opts))
		if turn == rootSeat && myMob == 0 {
			return -100_000 - depth
		}
		if turn != rootSeat && oppMob == 0 {
			return 100_000 + depth
		}
		return evaluateBoardWithMob(board, rootSeat, myMob, oppMob)
	}
	moves := LegalMoves(board, turn, opts)
	if len(moves) == 0 {
		if turn == rootSeat {
			return -100_000 - depth
		}
		return 100_000 + depth
	}
	orderMoves(moves)
	if maximizing {
		best := -1_000_000_000
		for _, mv := range moves {
			next := applyMoveToBoard(board, turn, mv)
			v := alphaBeta(next, opts, depth-1, alpha, beta, false, rootSeat, nodes)
			if v > best {
				best = v
			}
			if v > alpha {
				alpha = v
			}
			if beta <= alpha || *nodes >= maxBotNodes {
				break
			}
		}
		return best
	}
	best := 1_000_000_000
	for _, mv := range moves {
		next := applyMoveToBoard(board, turn, mv)
		v := alphaBeta(next, opts, depth-1, alpha, beta, true, rootSeat, nodes)
		if v < best {
			best = v
		}
		if v < beta {
			beta = v
		}
		if beta <= alpha || *nodes >= maxBotNodes {
			break
		}
	}
	return best
}

func evaluateBoardWithMob(board []int, rootSeat, myMob, oppMob int) int {
	score := 0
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
	score += (myMob - oppMob) * 2
	return score
}
