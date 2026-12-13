package wordtiles

import "fmt"

// VerifySessionRequest describes a completed or in-progress Wordtiles guess transcript
// for authoritative replay and validation.
type VerifySessionRequest struct {
	Mode     Mode     `json:"mode"`
	HardMode bool     `json:"hardMode"`
	Targets  []string `json:"targets"`
	Guesses  []string `json:"guesses"`
}

// VerifySessionResult returns the authoritative game status, guess count, and per-board evaluations.
type VerifySessionResult struct {
	Mode       Mode                `json:"mode"`
	HardMode   bool                `json:"hardMode"`
	Status     GameStatus          `json:"status"`
	Won        bool                `json:"won"`
	GuessCount int                 `json:"guessCount"`
	MaxGuesses int                 `json:"maxGuesses"`
	Boards     []QuordleBoardState `json:"boards"`
}

// VerifySession deterministically replays every guess in a Wordtiles session, validating
// dictionary membership, Hard Mode rules (when enabled in single-board modes), guess limits,
// and official win/loss outcome (D53–D54).
func VerifySession(req VerifySessionRequest) (VerifySessionResult, error) {
	cfg, err := ConfigForMode(req.Mode)
	if err != nil {
		return VerifySessionResult{}, err
	}
	if len(req.Targets) != cfg.BoardCount {
		return VerifySessionResult{}, fmt.Errorf("%w: expected %d targets for %s, got %d", ErrInvalidTargetCount, cfg.BoardCount, cfg.Mode, len(req.Targets))
	}
	if len(req.Guesses) > cfg.MaxGuesses {
		return VerifySessionResult{}, fmt.Errorf("%w: got %d guesses (max %d)", ErrTooManyGuesses, len(req.Guesses), cfg.MaxGuesses)
	}

	normTargets := make([]string, cfg.BoardCount)
	for i, rawTarget := range req.Targets {
		nt, ok := NormalizeWord(rawTarget)
		if !ok {
			return VerifySessionResult{}, fmt.Errorf("%w: target[%d]", ErrInvalidWord, i)
		}
		if len(nt) != cfg.WordLength {
			return VerifySessionResult{}, fmt.Errorf("%w: target[%d] len=%d (expected %d)", ErrLengthMismatch, i, len(nt), cfg.WordLength)
		}
		normTargets[i] = nt
	}

	normGuesses := make([]string, len(req.Guesses))
	for i, rawGuess := range req.Guesses {
		ng, ok := NormalizeWord(rawGuess)
		if !ok {
			return VerifySessionResult{}, fmt.Errorf("%w: guess[%d]", ErrInvalidWord, i)
		}
		if len(ng) != cfg.WordLength {
			return VerifySessionResult{}, fmt.Errorf("%w: guess[%d] len=%d (expected %d)", ErrLengthMismatch, i, len(ng), cfg.WordLength)
		}
		if !IsValidGuess(cfg.WordLength, ng) {
			return VerifySessionResult{}, fmt.Errorf("%w: guess[%d] %q", ErrInvalidGuess, i, ng)
		}
		normGuesses[i] = ng
	}

	if cfg.Mode == ModeQuordle {
		var targets4 [4]string
		copy(targets4[:], normTargets)
		if req.HardMode {
			boards := make([]QuordleBoardState, 4)
			for i := 0; i < 4; i++ {
				boards[i] = QuordleBoardState{
					Index:  i,
					Target: normTargets[i],
					Rows:   make([]EvaluatedGuess, 0, len(normGuesses)),
				}
			}
			for gIdx, ng := range normGuesses {
				allSolved := true
				for b := 0; b < 4; b++ {
					if !boards[b].Solved {
						allSolved = false
						break
					}
				}
				if allSolved {
					return VerifySessionResult{}, ErrExtraGuessesAfterWin
				}
				if err := ValidateQuordleHardMode(boards, ng); err != nil {
					return VerifySessionResult{}, err
				}
				for b := 0; b < 4; b++ {
					if boards[b].Solved {
						continue
					}
					states, err := EvaluateGuess(normTargets[b], ng)
					if err != nil {
						return VerifySessionResult{}, err
					}
					boards[b].Rows = append(boards[b].Rows, EvaluatedGuess{
						Word:   ng,
						States: states,
					})
					if isAllCorrect(states) {
						boards[b].Solved = true
						boards[b].SolvedAtGuess = gIdx + 1
					}
				}
			}
		}
		qState, err := EvaluateQuordle(targets4, normGuesses)
		if err != nil {
			return VerifySessionResult{}, err
		}
		return VerifySessionResult{
			Mode:       cfg.Mode,
			HardMode:   req.HardMode,
			Status:     qState.Status,
			Won:        qState.Won,
			GuessCount: qState.GuessCount,
			MaxGuesses: qState.MaxGuesses,
			Boards:     qState.Boards,
		}, nil
	}

	board := QuordleBoardState{
		Index:  0,
		Target: normTargets[0],
		Rows:   make([]EvaluatedGuess, 0, len(normGuesses)),
	}

	for gIdx, ng := range normGuesses {
		if board.Solved {
			return VerifySessionResult{}, ErrExtraGuessesAfterWin
		}
		if req.HardMode {
			if err := ValidateHardMode(board.Rows, ng); err != nil {
				return VerifySessionResult{}, err
			}
		}
		states, err := EvaluateGuess(board.Target, ng)
		if err != nil {
			return VerifySessionResult{}, err
		}
		board.Rows = append(board.Rows, EvaluatedGuess{
			Word:   ng,
			States: states,
		})
		if isAllCorrect(states) {
			board.Solved = true
			board.SolvedAtGuess = gIdx + 1
		}
	}

	status := StatusPlaying
	won := false
	if board.Solved {
		status = StatusWon
		won = true
	} else if len(normGuesses) >= cfg.MaxGuesses {
		status = StatusLost
	}

	return VerifySessionResult{
		Mode:       cfg.Mode,
		HardMode:   req.HardMode,
		Status:     status,
		Won:        won,
		GuessCount: len(normGuesses),
		MaxGuesses: cfg.MaxGuesses,
		Boards:     []QuordleBoardState{board},
	}, nil
}
