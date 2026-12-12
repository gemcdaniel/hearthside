package wordtiles

import "fmt"

// QuordleBoardState captures the evaluated rows and solve status of one of the 4 Quordle boards.
type QuordleBoardState struct {
	Index         int              `json:"index"`
	Target        string           `json:"target,omitempty"`
	Rows          []EvaluatedGuess `json:"rows"`
	Solved        bool             `json:"solved"`
	SolvedAtGuess int              `json:"solvedAtGuess,omitempty"`
}

// QuordleState summarizes a 4-board Quordle match after evaluating guesses in order.
type QuordleState struct {
	Status     GameStatus          `json:"status"`
	Won        bool                `json:"won"`
	GuessCount int                 `json:"guessCount"`
	MaxGuesses int                 `json:"maxGuesses"`
	Boards     []QuordleBoardState `json:"boards"`
}

func isAllCorrect(states []TileState) bool {
	if len(states) == 0 {
		return false
	}
	for _, st := range states {
		if st != TileCorrect {
			return false
		}
	}
	return true
}

// EvaluateQuordle evaluates guesses across 4 simultaneous 5-letter target boards (D54).
// Each board stops accumulating rows once solved; solving all 4 within 9 guesses wins.
func EvaluateQuordle(targets [4]string, guesses []string) (QuordleState, error) {
	if len(guesses) > QuordleMaxGuesses {
		return QuordleState{}, fmt.Errorf("%w: got %d guesses (max %d)", ErrTooManyGuesses, len(guesses), QuordleMaxGuesses)
	}

	normTargets := make([]string, 4)
	boards := make([]QuordleBoardState, 4)
	for i := 0; i < 4; i++ {
		nt, ok := NormalizeWord(targets[i])
		if !ok {
			return QuordleState{}, fmt.Errorf("%w: target[%d]", ErrInvalidWord, i)
		}
		if len(nt) != 5 {
			return QuordleState{}, fmt.Errorf("%w: target[%d] len=%d (expected 5)", ErrLengthMismatch, i, len(nt))
		}
		normTargets[i] = nt
		boards[i] = QuordleBoardState{
			Index:  i,
			Target: nt,
			Rows:   make([]EvaluatedGuess, 0, len(guesses)),
		}
	}

	for gIdx, rawGuess := range guesses {
		normGuess, ok := NormalizeWord(rawGuess)
		if !ok {
			return QuordleState{}, fmt.Errorf("%w: guess[%d]", ErrInvalidWord, gIdx)
		}
		if len(normGuess) != 5 {
			return QuordleState{}, fmt.Errorf("%w: guess[%d] len=%d (expected 5)", ErrLengthMismatch, gIdx, len(normGuess))
		}

		allSolvedBefore := true
		for b := 0; b < 4; b++ {
			if !boards[b].Solved {
				allSolvedBefore = false
				break
			}
		}
		if allSolvedBefore {
			return QuordleState{}, ErrExtraGuessesAfterWin
		}

		for b := 0; b < 4; b++ {
			if boards[b].Solved {
				continue
			}
			states, err := EvaluateGuess(normTargets[b], normGuess)
			if err != nil {
				return QuordleState{}, err
			}
			boards[b].Rows = append(boards[b].Rows, EvaluatedGuess{
				Word:   normGuess,
				States: states,
			})
			if isAllCorrect(states) {
				boards[b].Solved = true
				boards[b].SolvedAtGuess = gIdx + 1
			}
		}
	}

	solvedCount := 0
	for b := 0; b < 4; b++ {
		if boards[b].Solved {
			solvedCount++
		}
	}

	status := StatusPlaying
	won := false
	if solvedCount == 4 {
		status = StatusWon
		won = true
	} else if len(guesses) >= QuordleMaxGuesses {
		status = StatusLost
	}

	return QuordleState{
		Status:     status,
		Won:        won,
		GuessCount: len(guesses),
		MaxGuesses: QuordleMaxGuesses,
		Boards:     boards,
	}, nil
}
