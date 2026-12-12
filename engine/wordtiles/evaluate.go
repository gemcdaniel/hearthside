package wordtiles

import "fmt"

// EvaluateGuess evaluates guess against target using standard two-pass duplicate-letter
// rules (D53): exact position matches consume target letters first; misplaced matches then
// consume remaining unconsumed target letters left to right.
func EvaluateGuess(target, guess string) ([]TileState, error) {
	normTarget, ok := NormalizeWord(target)
	if !ok {
		return nil, fmt.Errorf("%w: target", ErrInvalidWord)
	}
	normGuess, ok := NormalizeWord(guess)
	if !ok {
		return nil, fmt.Errorf("%w: guess", ErrInvalidWord)
	}
	if len(normTarget) != len(normGuess) {
		return nil, fmt.Errorf("%w: target len=%d, guess len=%d", ErrLengthMismatch, len(normTarget), len(normGuess))
	}

	n := len(normTarget)
	states := make([]TileState, n)
	var remaining [26]int

	// Pass 1: mark exact matches and count unconsumed target letters.
	for i := 0; i < n; i++ {
		if normGuess[i] == normTarget[i] {
			states[i] = TileCorrect
		} else {
			states[i] = TileAbsent
			remaining[normTarget[i]-'A']++
		}
	}

	// Pass 2: assign misplaced matches only up to remaining target counts.
	for i := 0; i < n; i++ {
		if states[i] == TileCorrect {
			continue
		}
		idx := normGuess[i] - 'A'
		if remaining[idx] > 0 {
			states[i] = TilePresent
			remaining[idx]--
		}
	}

	return states, nil
}
