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

	wordLen := len(normCand)
	locked := make([]byte, wordLen)
	var minLetterCounts [26]int

	for _, entry := range history {
		normWord, validWord := NormalizeWord(entry.Word)
		if !validWord {
			return fmt.Errorf("%w: history word", ErrInvalidWord)
		}
		if len(normWord) != wordLen || len(entry.States) != wordLen {
			return fmt.Errorf("%w: history entry len=%d/%d, candidate len=%d", ErrLengthMismatch, len(normWord), len(entry.States), wordLen)
		}

		var guessRevealed [26]int
		for i := 0; i < wordLen; i++ {
			st := entry.States[i]
			ch := normWord[i]
			switch st {
			case TileCorrect:
				if locked[i] == 0 {
					locked[i] = ch
				}
				guessRevealed[ch-'A']++
			case TilePresent:
				guessRevealed[ch-'A']++
			case TileAbsent:
			default:
				return fmt.Errorf("%w: unknown tile state %q", ErrInvalidWord, st)
			}
		}

		for idx := 0; idx < 26; idx++ {
			if guessRevealed[idx] > minLetterCounts[idx] {
				minLetterCounts[idx] = guessRevealed[idx]
			}
		}
	}

	// Enforce locked green positions first.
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

	// Enforce minimum revealed letter counts (handling duplicate yellow/green reveals accurately).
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
