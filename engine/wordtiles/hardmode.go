package wordtiles

import "fmt"

// EvaluatedGuess pairs a normalized guess with its per-position TileStates.
type EvaluatedGuess struct {
	Word   string      `json:"word"`
	States []TileState `json:"states"`
}

// HardModeViolationKind identifies why a candidate guess violates Hard Mode.
type HardModeViolationKind string

const (
	// ViolationLockedGreen indicates a revealed green letter was omitted from its locked position.
	ViolationLockedGreen HardModeViolationKind = "locked_green"
	// ViolationMissingYellow indicates a revealed letter was reused fewer times than revealed.
	ViolationMissingYellow HardModeViolationKind = "missing_yellow"
)

// HardModeViolation describes a structured Hard Mode rule violation (D54).
type HardModeViolation struct {
	Kind          HardModeViolationKind `json:"kind"`
	Position      int                   `json:"position,omitempty"`
	Letter        string                `json:"letter"`
	RequiredCount int                   `json:"requiredCount,omitempty"`
	Message       string                `json:"message"`
}

// Error implements error for HardModeViolation.
func (v *HardModeViolation) Error() string {
	return v.Message
}

func ordinalPosition(pos int) string {
	switch pos {
	case 1:
		return "1st"
	case 2:
		return "2nd"
	case 3:
		return "3rd"
	default:
		return fmt.Sprintf("%dth", pos)
	}
}

func extractHardModeConstraints(history []EvaluatedGuess, wordLen int) ([]byte, [26]int, bool, error) {
	locked := make([]byte, wordLen)
	var minLetterCounts [26]int
	hasClues := false

	for _, entry := range history {
		normWord, validWord := NormalizeWord(entry.Word)
		if !validWord {
			return nil, minLetterCounts, false, fmt.Errorf("%w: history word", ErrInvalidWord)
		}
		if len(normWord) != wordLen || len(entry.States) != wordLen {
			return nil, minLetterCounts, false, fmt.Errorf("%w: history entry len=%d/%d, candidate len=%d", ErrLengthMismatch, len(normWord), len(entry.States), wordLen)
		}

		var guessRevealed [26]int
		for i := 0; i < wordLen; i++ {
			st := entry.States[i]
			ch := normWord[i]
			switch st {
			case TileCorrect:
				hasClues = true
				if locked[i] == 0 {
					locked[i] = ch
				}
				guessRevealed[ch-'A']++
			case TilePresent:
				hasClues = true
				guessRevealed[ch-'A']++
			case TileAbsent:
			default:
				return nil, minLetterCounts, false, fmt.Errorf("%w: unknown tile state %q", ErrInvalidWord, st)
			}
		}

		for idx := 0; idx < 26; idx++ {
			if guessRevealed[idx] > minLetterCounts[idx] {
				minLetterCounts[idx] = guessRevealed[idx]
			}
		}
	}

	return locked, minLetterCounts, hasClues, nil
}

func checkHardModeConstraints(locked []byte, minLetterCounts [26]int, normCand string) error {
	wordLen := len(normCand)
	for i := 0; i < wordLen; i++ {
		if locked[i] != 0 && normCand[i] != locked[i] {
			letter := string(locked[i])
			return &HardModeViolation{
				Kind:     ViolationLockedGreen,
				Position: i,
				Letter:   letter,
				Message:  fmt.Sprintf("%s letter must be %s", ordinalPosition(i+1), letter),
			}
		}
	}

	var candCounts [26]int
	for i := 0; i < wordLen; i++ {
		candCounts[normCand[i]-'A']++
	}
	for idx := 0; idx < 26; idx++ {
		req := minLetterCounts[idx]
		if req > 0 && candCounts[idx] < req {
			letter := string(byte('A' + idx))
			msg := fmt.Sprintf("Guess must contain %s", letter)
			if req > 1 {
				msg = fmt.Sprintf("Guess must contain %d %s's", req, letter)
			}
			return &HardModeViolation{
				Kind:          ViolationMissingYellow,
				Letter:        letter,
				RequiredCount: req,
				Message:       msg,
			}
		}
	}

	return nil
}

// ValidateHardMode verifies that candidate satisfies every green lock and revealed letter count
// from prior evaluated guesses (D54). Returns nil when valid, or a *HardModeViolation / error.
func ValidateHardMode(history []EvaluatedGuess, candidate string) error {
	normCand, ok := NormalizeWord(candidate)
	if !ok {
		return fmt.Errorf("%w: candidate", ErrInvalidWord)
	}
	if len(history) == 0 {
		return nil
	}

	locked, minLetterCounts, _, err := extractHardModeConstraints(history, len(normCand))
	if err != nil {
		return err
	}
	return checkHardModeConstraints(locked, minLetterCounts, normCand)
}

type boardConstraint struct {
	locked    []byte
	minCounts [26]int
}

// ValidateQuordleHardMode enforces Hard Mode across all unsolved Quordle boards without deadlocking.
// When the combined green/yellow constraints across unsolved boards are mutually satisfiable,
// candidate must satisfy all of them; if boards demand conflicting clues, candidate must satisfy
// at least one constrained unsolved board.
func ValidateQuordleHardMode(boards []QuordleBoardState, candidate string) error {
	normCand, ok := NormalizeWord(candidate)
	if !ok {
		return fmt.Errorf("%w: candidate", ErrInvalidWord)
	}
	wordLen := len(normCand)
	if wordLen != 5 {
		return fmt.Errorf("%w: candidate len=%d (expected 5)", ErrLengthMismatch, wordLen)
	}

	constrained := make([]boardConstraint, 0, len(boards))
	for _, b := range boards {
		if b.Solved || len(b.Rows) == 0 {
			continue
		}
		locked, minCounts, hasClues, err := extractHardModeConstraints(b.Rows, wordLen)
		if err != nil {
			return err
		}
		if hasClues {
			constrained = append(constrained, boardConstraint{
				locked:    locked,
				minCounts: minCounts,
			})
		}
	}

	if len(constrained) == 0 {
		return nil
	}

	combinedLocked := make([]byte, wordLen)
	var combinedMin [26]int
	unionSatisfiable := true

	for _, c := range constrained {
		for i := 0; i < wordLen; i++ {
			if c.locked[i] == 0 {
				continue
			}
			if combinedLocked[i] != 0 && combinedLocked[i] != c.locked[i] {
				unionSatisfiable = false
				break
			}
			combinedLocked[i] = c.locked[i]
		}
		if !unionSatisfiable {
			break
		}
		for idx := 0; idx < 26; idx++ {
			if c.minCounts[idx] > combinedMin[idx] {
				combinedMin[idx] = c.minCounts[idx]
			}
		}
	}

	if unionSatisfiable {
		var lockedLetterCount [26]int
		for i := 0; i < wordLen; i++ {
			if combinedLocked[i] != 0 {
				lockedLetterCount[combinedLocked[i]-'A']++
			}
		}
		totalRequired := 0
		for idx := 0; idx < 26; idx++ {
			req := combinedMin[idx]
			if lockedLetterCount[idx] > req {
				req = lockedLetterCount[idx]
			}
			totalRequired += req
		}
		if totalRequired > wordLen {
			unionSatisfiable = false
		}
	}

	if unionSatisfiable {
		return checkHardModeConstraints(combinedLocked, combinedMin, normCand)
	}

	var firstViolation error
	for _, c := range constrained {
		err := checkHardModeConstraints(c.locked, c.minCounts, normCand)
		if err == nil {
			return nil
		}
		if firstViolation == nil {
			firstViolation = err
		}
	}
	return firstViolation
}
