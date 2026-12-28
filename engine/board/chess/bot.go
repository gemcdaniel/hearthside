package chess

import (
	"errors"
	"math/rand/v2"
	"sort"

	"github.com/gemcdaniel/hearthside/engine/cards"
)

const (
	mateScore = 100000
	infScore  = 1_000_000_000
)

var matCentipawns = [7]int{0, 100, 320, 330, 500, 900, 20000}

// Piece-square tables from White's perspective (row 0 = rank 8, row 7 = rank 1).
var pawnPST = [64]int{
	0, 0, 0, 0, 0, 0, 0, 0,
	50, 50, 50, 50, 50, 50, 50, 50,
	10, 10, 20, 30, 30, 20, 10, 10,
	5, 5, 10, 27, 27, 10, 5, 5,
	0, 0, 0, 24, 24, 0, 0, 0,
	5, -5, -10, 0, 0, -10, -5, 5,
	5, 10, 10, -20, -20, 10, 10, 5,
	0, 0, 0, 0, 0, 0, 0, 0,
}

var knightPST = [64]int{
	-50, -40, -30, -30, -30, -30, -40, -50,
	-40, -20, 0, 0, 0, 0, -20, -40,
	-30, 0, 10, 15, 15, 10, 0, -30,
	-30, 5, 15, 20, 20, 15, 5, -30,
	-30, 0, 15, 20, 20, 15, 0, -30,
	-30, 5, 10, 15, 15, 10, 5, -30,
	-40, -20, 0, 5, 5, 0, -20, -40,
	-50, -40, -30, -30, -30, -30, -40, -50,
}

var bishopPST = [64]int{
	-20, -10, -10, -10, -10, -10, -10, -20,
	-10, 0, 0, 0, 0, 0, 0, -10,
	-10, 0, 5, 10, 10, 5, 0, -10,
	-10, 5, 5, 10, 10, 5, 5, -10,
	-10, 0, 10, 10, 10, 10, 0, -10,
	-10, 10, 10, 10, 10, 10, 10, -10,
	-10, 5, 0, 0, 0, 0, 5, -10,
	-20, -10, -10, -10, -10, -10, -10, -20,
}

var kingMidPST = [64]int{
	-30, -40, -40, -50, -50, -40, -40, -30,
	-30, -40, -40, -50, -50, -40, -40, -30,
	-30, -40, -40, -50, -50, -40, -40, -30,
	-30, -40, -40, -50, -50, -40, -40, -30,
	-20, -30, -30, -40, -40, -30, -30, -20,
	-10, -20, -20, -20, -20, -20, -20, -10,
	20, 20, 0, 0, 0, 0, 20, 20,
	20, 30, 10, 0, 0, 10, 30, 20,
}

var kingEndPST = [64]int{
	-50, -40, -30, -20, -20, -30, -40, -50,
	-30, -20, -10, 0, 0, -10, -20, -30,
	-30, -10, 20, 30, 30, 20, -10, -30,
	-30, -10, 30, 40, 40, 30, -10, -30,
	-30, -10, 30, 40, 40, 30, -10, -30,
	-30, -10, 20, 30, 30, 20, -10, -30,
	-30, -30, 0, 0, 0, 0, -30, -30,
	-50, -30, -30, -30, -30, -30, -30, -50,
}

func isEndgame(board [64]int8) bool {
	nonPawn := 0
	for _, p := range board {
		m := absPiece(p)
		switch m {
		case pieceQueen, pieceRook:
			nonPawn += 2
		case pieceBishop, pieceKnight:
			nonPawn++
		}
	}
	return nonPawn <= 6
}

func evaluate(board [64]int8, sideToMove int) int {
	endgame := isEndgame(board)
	score := 0
	for sq, p := range board {
		if p == pieceNone {
			continue
		}
		mag := absPiece(p)
		val := matCentipawns[mag]
		pstSq := sq
		if p < 0 {
			pstSq = (7-sqRow(sq))*8 + sqCol(sq)
		}
		switch mag {
		case piecePawn:
			val += pawnPST[pstSq]
		case pieceKnight:
			val += knightPST[pstSq]
		case pieceBishop:
			val += bishopPST[pstSq]
		case pieceKing:
			if endgame {
				val += kingEndPST[pstSq]
			} else {
				val += kingMidPST[pstSq]
			}
		}
		if p > 0 {
			score += val
		} else {
			score -= val
		}
	}
	if sideToMove == SideBlack {
		return -score
	}
	return score
}

func orderMoves(board [64]int8, moves []Move) {
	sort.SliceStable(moves, func(i, j int) bool {
		return moveOrderScore(board, moves[i]) > moveOrderScore(board, moves[j])
	})
}

func moveOrderScore(board [64]int8, m Move) int {
	s := 0
	if m.IsCapture {
		victim := matCentipawns[absPiece(board[m.To])]
		if m.IsEnPassant {
			victim = 100
		}
		attacker := matCentipawns[absPiece(board[m.From])]
		s += 10000 + victim*10 - attacker
	}
	if m.Promotion != "" {
		s += 9000
	}
	if m.IsCastle {
		s += 200
	}
	return s
}

// ComputeBotAction chooses a legal Chess action for the active bot seat.
func ComputeBotAction(state *GameState, seatIndex int, cfg cards.BotConfig) (Action, error) {
	if err := validateState(state); err != nil {
		return Action{}, err
	}
	if state.Phase != PhasePlaying {
		return Action{}, errors.New("game already finished")
	}
	if seatIndex != 0 && seatIndex != 1 {
		return Action{}, errors.New("invalid seat")
	}
	if state.DrawOfferedBy >= 0 && state.DrawOfferedBy != seatIndex {
		return Action{Type: ActionDeclineDraw}, nil
	}
	if seatIndex != state.Turn {
		return Action{}, errors.New("not bot turn")
	}

	legal := GenerateLegalMoves(state.Board, state.CastlingRights, state.EnPassantSq, state.SideToMove)
	if len(legal) == 0 {
		return Action{}, errors.New("no legal moves")
	}
	rng := rand.New(rand.NewPCG(state.Seed^uint64(seatIndex)*199, uint64(state.MoveCount+1)*0x9e3779b97f4a7c15))

	switch cfg.Difficulty {
	case cards.DifficultyEasy:
		type scoredMove struct {
			move  Move
			score int
		}
		scored := make([]scoredMove, 0, len(legal))
		for _, m := range legal {
			nb, _, _, _ := applyMoveRaw(state.Board, state.CastlingRights, state.EnPassantSq, state.SideToMove, m)
			s := -evaluate(nb, 1-state.SideToMove)
			scored = append(scored, scoredMove{move: m, score: s})
		}
		sort.Slice(scored, func(i, j int) bool { return scored[i].score > scored[j].score })
		pool := 6
		if len(scored) < pool {
			pool = len(scored)
		}
		chosen := scored[rng.IntN(pool)].move
		return Action{Type: ActionMove, From: chosen.From, To: chosen.To, Promotion: chosen.Promotion}, nil

	case cards.DifficultyMedium:
		orderMoves(state.Board, legal)
		best := legal[0]
		bestScore := -infScore
		for _, m := range legal {
			nb, nc, nep, _ := applyMoveRaw(state.Board, state.CastlingRights, state.EnPassantSq, state.SideToMove, m)
			score := -negamax(nb, nc, nep, 1-state.SideToMove, 1, -infScore, infScore, false)
			if score > bestScore || (score == bestScore && rng.IntN(3) == 0) {
				bestScore = score
				best = m
			}
		}
		return Action{Type: ActionMove, From: best.From, To: best.To, Promotion: best.Promotion}, nil

	default:
		orderMoves(state.Board, legal)
		best := legal[0]
		bestScore := -infScore
		alpha := -infScore
		for _, m := range legal {
			nb, nc, nep, _ := applyMoveRaw(state.Board, state.CastlingRights, state.EnPassantSq, state.SideToMove, m)
			score := -negamax(nb, nc, nep, 1-state.SideToMove, 2, -infScore, -alpha, true)
			if score > bestScore {
				bestScore = score
				best = m
			}
			if score > alpha {
				alpha = score
			}
		}
		return Action{Type: ActionMove, From: best.From, To: best.To, Promotion: best.Promotion}, nil
	}
}

func quiescence(board [64]int8, castling uint8, ep int, side, depth, alpha, beta int) int {
	standPat := evaluate(board, side)
	if standPat >= beta {
		return beta
	}
	if standPat > alpha {
		alpha = standPat
	}
	if depth <= 0 {
		return alpha
	}
	all := GenerateLegalMoves(board, castling, ep, side)
	caps := make([]Move, 0, len(all))
	for _, m := range all {
		if m.IsCapture || m.Promotion != "" {
			caps = append(caps, m)
		}
	}
	orderMoves(board, caps)
	for _, m := range caps {
		nb, nc, nep, _ := applyMoveRaw(board, castling, ep, side, m)
		score := -quiescence(nb, nc, nep, 1-side, depth-1, -beta, -alpha)
		if score >= beta {
			return beta
		}
		if score > alpha {
			alpha = score
		}
	}
	return alpha
}

func negamax(board [64]int8, castling uint8, ep int, side, depth, alpha, beta int, useQ bool) int {
	legal := GenerateLegalMoves(board, castling, ep, side)
	if len(legal) == 0 {
		if inCheck(board, side) {
			return -mateScore - depth
		}
		return 0
	}
	if depth <= 0 {
		if useQ {
			return quiescence(board, castling, ep, side, 2, alpha, beta)
		}
		return evaluate(board, side)
	}
	orderMoves(board, legal)
	best := -infScore
	for _, m := range legal {
		nb, nc, nep, _ := applyMoveRaw(board, castling, ep, side, m)
		score := -negamax(nb, nc, nep, 1-side, depth-1, -beta, -alpha, useQ)
		if score > best {
			best = score
		}
		if score > alpha {
			alpha = score
		}
		if alpha >= beta {
			break
		}
	}
	return best
}
