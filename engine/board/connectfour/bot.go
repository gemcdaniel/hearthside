package connectfour

import (
	"errors"
	"math"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

// ComputeBotAction selects a legal Connect Four column drop tuned by difficulty.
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
	legal := g.LegalColumns()
	if len(legal) == 0 {
		return Action{}, errors.New("no legal moves available")
	}
	boardCopy := append([]int(nil), g.Board...)
	piece := seatIndex + 1
	oppPiece := (1 - seatIndex) + 1
	rng := cards.NewRNG(g.Seed ^ uint64(g.ActionSeq+1)*0x9e3779b97f4a7c15 ^ uint64(seatIndex+3)*31)

	switch cfg.Difficulty {
	case cards.DifficultyEasy:
		// 40% chance to take an immediate win or block; otherwise pick a seeded random legal col.
		if rng.Intn(10) < 4 {
			if col, ok := findImmediateWin(boardCopy, g.Rows, g.Cols, g.Options.WinLength, piece); ok {
				return Action{Type: ActionDrop, Col: col}, nil
			}
			if col, ok := findImmediateWin(boardCopy, g.Rows, g.Cols, g.Options.WinLength, oppPiece); ok {
				return Action{Type: ActionDrop, Col: col}, nil
			}
		}
		return Action{Type: ActionDrop, Col: legal[rng.Intn(len(legal))]}, nil

	case cards.DifficultyMedium:
		if col, ok := findImmediateWin(boardCopy, g.Rows, g.Cols, g.Options.WinLength, piece); ok {
			return Action{Type: ActionDrop, Col: col}, nil
		}
		if col, ok := findImmediateWin(boardCopy, g.Rows, g.Cols, g.Options.WinLength, oppPiece); ok {
			return Action{Type: ActionDrop, Col: col}, nil
		}
		bestCol := legal[0]
		bestScore := math.Inf(-1)
		center := float64(g.Cols-1) / 2.0
		for _, col := range legal {
			row := landingRowBoard(boardCopy, g.Rows, g.Cols, col)
			boardCopy[row*g.Cols+col] = piece
			sc := evaluateBoard(boardCopy, g.Rows, g.Cols, g.Options.WinLength, piece, oppPiece)
			// Penalize dropping directly underneath an opponent immediate winning square.
			if row > 0 {
				if len(findWinningLine(boardCopy, g.Rows, g.Cols, g.Options.WinLength, row-1, col, oppPiece)) >= g.Options.WinLength {
					sc -= 500
				}
			}
			boardCopy[row*g.Cols+col] = 0
			sc -= math.Abs(float64(col)-center) * 2.5
			sc += float64(rng.Intn(3)) * 0.25
			if sc > bestScore {
				bestScore = sc
				bestCol = col
			}
		}
		return Action{Type: ActionDrop, Col: bestCol}, nil

	default: // Hard: alpha-beta minimax with center-column move ordering.
		if col, ok := findImmediateWin(boardCopy, g.Rows, g.Cols, g.Options.WinLength, piece); ok {
			return Action{Type: ActionDrop, Col: col}, nil
		}
		if col, ok := findImmediateWin(boardCopy, g.Rows, g.Cols, g.Options.WinLength, oppPiece); ok {
			return Action{Type: ActionDrop, Col: col}, nil
		}
		depth := 6
		if g.Cols >= 8 {
			depth = 5
		}
		ordered := orderColsCenterFirst(g.Cols)
		bestCol := legal[0]
		bestVal := -1_000_000_000
		alpha, beta := -1_000_000_000, 1_000_000_000
		for _, col := range ordered {
			row := landingRowBoard(boardCopy, g.Rows, g.Cols, col)
			if row < 0 {
				continue
			}
			boardCopy[row*g.Cols+col] = piece
			val := alphaBeta(boardCopy, g.Rows, g.Cols, g.Options.WinLength, depth-1, alpha, beta, false, piece, oppPiece, row, col, ordered)
			boardCopy[row*g.Cols+col] = 0
			if val > bestVal {
				bestVal = val
				bestCol = col
			}
			if val > alpha {
				alpha = val
			}
		}
		return Action{Type: ActionDrop, Col: bestCol}, nil
	}
}

func landingRowBoard(board []int, rows, cols, col int) int {
	if col < 0 || col >= cols {
		return -1
	}
	for r := rows - 1; r >= 0; r-- {
		if board[r*cols+col] == 0 {
			return r
		}
	}
	return -1
}

func findImmediateWin(board []int, rows, cols, winLen, piece int) (int, bool) {
	for _, col := range orderColsCenterFirst(cols) {
		row := landingRowBoard(board, rows, cols, col)
		if row < 0 {
			continue
		}
		board[row*cols+col] = piece
		won := len(findWinningLine(board, rows, cols, winLen, row, col, piece)) >= winLen
		board[row*cols+col] = 0
		if won {
			return col, true
		}
	}
	return -1, false
}

func orderColsCenterFirst(cols int) []int {
	out := make([]int, 0, cols)
	center := cols / 2
	out = append(out, center)
	for offset := 1; len(out) < cols; offset++ {
		if center-offset >= 0 {
			out = append(out, center-offset)
		}
		if center+offset < cols && len(out) < cols {
			out = append(out, center+offset)
		}
	}
	return out
}

func alphaBeta(board []int, rows, cols, winLen, depth, alpha, beta int, maximizing bool, piece, oppPiece, lastR, lastC int, ordered []int) int {
	lastPlayer := piece
	if maximizing {
		lastPlayer = oppPiece
	}
	if len(findWinningLine(board, rows, cols, winLen, lastR, lastC, lastPlayer)) >= winLen {
		if lastPlayer == piece {
			return 100_000 + depth
		}
		return -100_000 - depth
	}
	anyMove := false
	for _, col := range ordered {
		if board[col] == 0 {
			anyMove = true
			break
		}
	}
	if !anyMove {
		return 0
	}
	if depth == 0 {
		return int(evaluateBoard(board, rows, cols, winLen, piece, oppPiece))
	}

	if maximizing {
		best := -1_000_000_000
		for _, col := range ordered {
			row := landingRowBoard(board, rows, cols, col)
			if row < 0 {
				continue
			}
			board[row*cols+col] = piece
			v := alphaBeta(board, rows, cols, winLen, depth-1, alpha, beta, false, piece, oppPiece, row, col, ordered)
			board[row*cols+col] = 0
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
	for _, col := range ordered {
		row := landingRowBoard(board, rows, cols, col)
		if row < 0 {
			continue
		}
		board[row*cols+col] = oppPiece
		v := alphaBeta(board, rows, cols, winLen, depth-1, alpha, beta, true, piece, oppPiece, row, col, ordered)
		board[row*cols+col] = 0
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

func scoreWindow(pCount, oCount int) float64 {
	if pCount > 0 && oCount > 0 {
		return 0
	}
	switch pCount {
	case 4:
		return 10000
	case 3:
		return 15
	case 2:
		return 3
	}
	switch oCount {
	case 4:
		return -10000
	case 3:
		return -18
	case 2:
		return -3
	}
	return 0
}

func evaluateBoard(board []int, rows, cols, winLen, piece, oppPiece int) float64 {
	score := 0.0
	centerCol := cols / 2
	for r := 0; r < rows; r++ {
		switch board[r*cols+centerCol] {
		case piece:
			score += 4
		case oppPiece:
			score -= 4
		}
	}
	dirs := [][2]int{{0, 1}, {1, 0}, {1, 1}, {1, -1}}
	for r := 0; r < rows; r++ {
		for c := 0; c < cols; c++ {
			for _, d := range dirs {
				endR := r + d[0]*(winLen-1)
				endC := c + d[1]*(winLen-1)
				if endR < 0 || endR >= rows || endC < 0 || endC >= cols {
					continue
				}
				pCount, oCount := 0, 0
				for k := 0; k < winLen; k++ {
					switch board[(r+d[0]*k)*cols+(c+d[1]*k)] {
					case piece:
						pCount++
					case oppPiece:
						oCount++
					}
				}
				score += scoreWindow(pCount, oCount)
			}
		}
	}
	return score
}
