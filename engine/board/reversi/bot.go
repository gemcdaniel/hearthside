package reversi

import (
	"errors"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const maxBotNodes = 40_000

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

func isLegalMoveFast(board []int, seatIndex, row, col int) bool {
	if board[row*BoardSize+col] != Empty {
		return false
	}
	piece := seatIndex + 1
	opp := (1 - seatIndex) + 1
	for _, d := range allDirs {
		dr, dc := d[0], d[1]
		r, c := row+dr, col+dc
		sawOpp := false
		for inBounds(r, c) && board[r*BoardSize+c] == opp {
			sawOpp = true
			r += dr
			c += dc
		}
		if sawOpp && inBounds(r, c) && board[r*BoardSize+c] == piece {
			return true
		}
	}
	return false
}

func countLegalMoves(board []int, seatIndex int) int {
	n := 0
	for r := 0; r < BoardSize; r++ {
		for c := 0; c < BoardSize; c++ {
			if isLegalMoveFast(board, seatIndex, r, c) {
				n++
			}
		}
	}
	return n
}

func orderCellsByWeight(cells []Cell) {
	sort.SliceStable(cells, func(i, j int) bool {
		return posWeights[cells[i].Row*BoardSize+cells[i].Col] > posWeights[cells[j].Row*BoardSize+cells[j].Col]
	})
}

// ComputeBotAction selects a legal Reversi move tuned by difficulty.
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

	default: // Hard: alpha-beta depth 5 with positional ordering, mobility, and node cap.
		orderCellsByWeight(legal)
		best := legal[0]
		bestVal := -1_000_000_000
		alpha, beta := -1_000_000_000, 1_000_000_000
		nodes := 0
		for _, mv := range legal {
			flips := FlipsForMove(g.Board, seatIndex, mv.Row, mv.Col)
			next := applyMoveToBoard(g.Board, seatIndex, mv.Row, mv.Col, flips)
			val := alphaBeta(next, 1-seatIndex, 4, alpha, beta, seatIndex, &nodes)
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
		return Action{Type: "place", Row: best.Row, Col: best.Col}, nil
	}
}

func alphaBeta(board []int, turn, depth, alpha, beta, rootSeat int, nodes *int) int {
	*nodes++
	if depth == 0 || *nodes >= maxBotNodes {
		myMob := countLegalMoves(board, rootSeat)
		oppMob := countLegalMoves(board, 1-rootSeat)
		if myMob == 0 && oppMob == 0 {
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
		return evaluateBoardWithMob(board, rootSeat, myMob, oppMob)
	}
	moves := LegalMoves(board, turn)
	if len(moves) == 0 {
		oppCount := countLegalMoves(board, 1-turn)
		if oppCount == 0 {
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
		return alphaBeta(board, 1-turn, depth-1, alpha, beta, rootSeat, nodes)
	}
	orderCellsByWeight(moves)

	maximizing := turn == rootSeat
	if maximizing {
		best := -1_000_000_000
		for _, mv := range moves {
			flips := FlipsForMove(board, turn, mv.Row, mv.Col)
			next := applyMoveToBoard(board, turn, mv.Row, mv.Col, flips)
			v := alphaBeta(next, 1-turn, depth-1, alpha, beta, rootSeat, nodes)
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
		flips := FlipsForMove(board, turn, mv.Row, mv.Col)
		next := applyMoveToBoard(board, turn, mv.Row, mv.Col, flips)
		v := alphaBeta(next, 1-turn, depth-1, alpha, beta, rootSeat, nodes)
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
	return posScore + (myMob-oppMob)*10
}
