package reversi

import (
	"errors"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

var posWeights = [64]int{
	120, -25, 20, 5, 5, 20, -25, 120,
	-25, -45, -5, -5, -5, -5, -45, -25,
	20, -5, 15, 3, 3, 15, -5, 20,
	5, -5, 3, 3, 3, 3, -5, 5,
	5, -5, 3, 3, 3, 3, -5, 5,
	20, -5, 15, 3, 3, 15, -5, 20,
	-25, -45, -5, -5, -5, -5, -45, -25,
	120, -25, 20, 5, 5, 20, -25, 120,
}

// ComputeBotAction selects a legal Reversi move tuned by difficulty.
func ComputeBotAction(g *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if g == nil {
		return Action{}, errors.New("nil game state")
	}
	if g.Phase != PhasePlaying {
		return Action{}, errors.New("game is already finished")
	}
	legal := LegalMoves(g.Board, seatIndex)
	if len(legal) == 0 {
		return Action{}, errors.New("no legal moves available")
	}
	rng := cards.NewRNG(g.Seed ^ uint64(g.ActionSeq+1)*0x9e3779b97f4a7c15 ^ uint64(seatIndex+7)*29)

	switch cfg.Difficulty {
	case cards.DifficultyEasy:
		chosen := legal[rng.Intn(len(legal))]
		return Action{Type: "place", Row: chosen.Row, Col: chosen.Col}, nil

	case cards.DifficultyMedium:
		best := legal[0]
		bestScore := -1_000_000
		for _, mv := range legal {
			flips := FlipsForMove(g.Board, seatIndex, mv.Row, mv.Col)
			sc := len(flips) * 10
			if isCorner(mv.Row, mv.Col) {
				sc += 100
			}
			sc += rng.Intn(4)
			if sc > bestScore {
				bestScore = sc
				best = mv
			}
		}
		return Action{Type: "place", Row: best.Row, Col: best.Col}, nil

	default: // Hard: alpha-beta depth 5 with positional weights, mobility, and endgame disc count.
		best := legal[0]
		bestVal := -1_000_000_000
		alpha, beta := -1_000_000_000, 1_000_000_000
		for _, mv := range legal {
			flips := FlipsForMove(g.Board, seatIndex, mv.Row, mv.Col)
			next := applyMoveToBoard(g.Board, seatIndex, mv.Row, mv.Col, flips)
			val := alphaBeta(next, 1-seatIndex, 4, alpha, beta, seatIndex)
			if val > bestVal {
				bestVal = val
				best = mv
			}
			if val > alpha {
				alpha = val
			}
		}
		return Action{Type: "place", Row: best.Row, Col: best.Col}, nil
	}
}

func alphaBeta(board []int, turn, depth, alpha, beta, rootSeat int) int {
	moves := LegalMoves(board, turn)
	oppMoves := LegalMoves(board, 1-turn)
	if len(moves) == 0 && len(oppMoves) == 0 {
		counts := countDiscs(board)
		diff := counts[rootSeat] - counts[1-rootSeat]
		if diff > 0 {
			return 50_000 + diff
		}
		if diff < 0 {
			return -50_000 + diff
		}
		return 0
	}
	if depth == 0 {
		return evaluateBoard(board, rootSeat)
	}
	if len(moves) == 0 {
		return alphaBeta(board, 1-turn, depth-1, alpha, beta, rootSeat)
	}

	maximizing := turn == rootSeat
	if maximizing {
		best := -1_000_000_000
		for _, mv := range moves {
			flips := FlipsForMove(board, turn, mv.Row, mv.Col)
			next := applyMoveToBoard(board, turn, mv.Row, mv.Col, flips)
			v := alphaBeta(next, 1-turn, depth-1, alpha, beta, rootSeat)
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
		flips := FlipsForMove(board, turn, mv.Row, mv.Col)
		next := applyMoveToBoard(board, turn, mv.Row, mv.Col, flips)
		v := alphaBeta(next, 1-turn, depth-1, alpha, beta, rootSeat)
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

func evaluateBoard(board []int, rootSeat int) int {
	myPiece := rootSeat + 1
	oppPiece := (1 - rootSeat) + 1
	counts := countDiscs(board)
	totalDiscs := counts[0] + counts[1]

	// Late endgame favors raw disc count.
	if totalDiscs >= 54 {
		return (counts[rootSeat] - counts[1-rootSeat]) * 50
	}

	posScore := 0
	for i := 0; i < 64; i++ {
		switch board[i] {
		case myPiece:
			posScore += posWeights[i]
		case oppPiece:
			posScore -= posWeights[i]
		}
	}
	myMob := len(LegalMoves(board, rootSeat))
	oppMob := len(LegalMoves(board, 1-rootSeat))
	return posScore + (myMob-oppMob)*10
}
