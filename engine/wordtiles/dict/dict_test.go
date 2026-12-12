package dict

import (
	"strings"
	"testing"
)

func TestDictionariesInvariants(t *testing.T) {
	t.Parallel()

	specs := []struct {
		length     int
		minAnswers int
		minGuesses int
	}{
		{length: 4, minAnswers: 500, minGuesses: 2000},
		{length: 5, minAnswers: 2000, minGuesses: 10000},
		{length: 6, minAnswers: 2000, minGuesses: 15000},
	}

	for _, sp := range specs {
		answers, guesses, ok := tablesForLength(sp.length)
		if !ok {
			t.Fatalf("tablesForLength(%d) = false", sp.length)
		}
		if answers.count < sp.minAnswers {
			t.Fatalf("answers_%d count=%d < min=%d", sp.length, answers.count, sp.minAnswers)
		}
		if guesses.count < sp.minGuesses {
			t.Fatalf("guesses_%d count=%d < min=%d", sp.length, guesses.count, sp.minGuesses)
		}
		if len(answers.raw)%answers.stride != 0 {
			t.Fatalf("answers_%d byte length %d is not multiple of stride %d", sp.length, len(answers.raw), answers.stride)
		}
		if len(guesses.raw)%guesses.stride != 0 {
			t.Fatalf("guesses_%d byte length %d is not multiple of stride %d", sp.length, len(guesses.raw), guesses.stride)
		}

		// Verify strict ascending order, uppercase ASCII A-Z, newline terminators, and answers ⊆ guesses.
		prev := ""
		for i := 0; i < answers.count; i++ {
			w := answers.at(i)
			if len(w) != sp.length {
				t.Fatalf("answers_%d[%d] = %q len=%d", sp.length, i, w, len(w))
			}
			if answers.raw[i*answers.stride+sp.length] != '\n' {
				t.Fatalf("answers_%d[%d] missing LF terminator", sp.length, i)
			}
			if _, valid := NormalizeWord(w); !valid || w != strings.ToUpper(w) {
				t.Fatalf("answers_%d[%d] = %q invalid ASCII uppercase", sp.length, i, w)
			}
			if i > 0 && w <= prev {
				t.Fatalf("answers_%d not strictly sorted at %d: %q <= %q", sp.length, i, w, prev)
			}
			prev = w
			if !IsValidAnswer(sp.length, w) {
				t.Fatalf("IsValidAnswer(%d, %q) = false", sp.length, w)
			}
			if !IsValidGuess(sp.length, w) {
				t.Fatalf("answer %q missing from guesses_%d", w, sp.length)
			}
		}

		prevGuess := ""
		for i := 0; i < guesses.count; i++ {
			w := guesses.at(i)
			if len(w) != sp.length {
				t.Fatalf("guesses_%d[%d] = %q len=%d", sp.length, i, w, len(w))
			}
			if guesses.raw[i*guesses.stride+sp.length] != '\n' {
				t.Fatalf("guesses_%d[%d] missing LF terminator", sp.length, i)
			}
			if _, valid := NormalizeWord(w); !valid || w != strings.ToUpper(w) {
				t.Fatalf("guesses_%d[%d] = %q invalid ASCII uppercase", sp.length, i, w)
			}
			if i > 0 && w <= prevGuess {
				t.Fatalf("guesses_%d not strictly sorted at %d: %q <= %q", sp.length, i, w, prevGuess)
			}
			prevGuess = w
			if !IsValidGuess(sp.length, w) {
				t.Fatalf("IsValidGuess(%d, %q) = false", sp.length, w)
			}
		}
	}
}

func TestFourLetterKidSafety(t *testing.T) {
	t.Parallel()

	blocked := []string{
		"ANAL", "ANUS", "ARSE", "BEER", "BONG", "BOOB", "BUTT", "CLIT", "COCK", "CRAP",
		"CUNT", "DAMN", "DEAD", "DICK", "DOPE", "DRUG", "DYKE", "FART", "FUCK", "GASH",
		"HELL", "HOMO", "HUMP", "JERK", "JIZZ", "KIKE", "KILL", "LEWD", "METH", "MILF",
		"NAZI", "NUDE", "ORGY", "PIMP", "PISS", "POOP", "PORN", "PRNK", "PUSS", "RAPE",
		"SCUM", "SEXY", "SHAG", "SHIT", "SLUT", "SMUT", "SPIC", "STAB", "SUCK", "TITS",
		"TURD", "TWAT", "WANK", "WEED", "WHOR", "WINE", "WOMB",
	}

	for _, word := range blocked {
		if IsValidAnswer(4, word) || IsValidGuess(4, word) {
			t.Fatalf("4-letter kid-friendly dictionary unexpectedly contains %q", word)
		}
	}

	friendly := []string{"BOOK", "TREE", "MOON", "STAR", "FISH", "FROG", "BEAR", "PLAY", "GAME", "COZY"}
	for _, word := range friendly {
		if !IsValidAnswer(4, word) || !IsValidGuess(4, word) {
			t.Fatalf("expected kid-friendly word %q to be valid in 4-letter mode", word)
		}
	}
}

func TestNormalizeAndLookupNormalization(t *testing.T) {
	t.Parallel()

	if !IsValidGuess(5, "  apple ") {
		t.Fatal("expected trimmed lowercase '  apple ' to match 5-letter guesses")
	}
	if IsValidGuess(5, "APPLE1") || IsValidGuess(5, "APPL") || IsValidGuess(7, "SEVENNN") {
		t.Fatal("expected invalid length/digit/unsupported length lookup to return false")
	}
	if _, ok := NormalizeWord("café"); ok {
		t.Fatal("expected non-ASCII word to fail normalization")
	}
	if _, ok := NormalizeWord("   "); ok {
		t.Fatal("expected blank input to fail normalization")
	}
}
