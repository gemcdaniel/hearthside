package dict

import (
	"sync"
	"testing"
)

func TestDictionaryIntegrityAndLookups(t *testing.T) {
	count := WordCount()
	if count < 50_000 {
		t.Fatalf("expected >= 50,000 words in embedded dictionary, got %d", count)
	}

	validWords := []string{
		"CAT", "DOG", "SUN",
		"TREE", "PLAY", "QUAD", "QUIT", "QUIZ",
		"QUAIL", "QUEEN", "QUEST", "QUICK", "QUIET", "QUILT", "QUOTE",
		"AQUA", "EQUAL", "LIQUID", "SQUARE", "SQUEAK", "SEQUEL",
		"QUESTION", "TREASURE", "CHOCOLATE", "WONDERFUL", "ADVENTURE",
	}
	for _, w := range validWords {
		if !IsWord(w) {
			t.Errorf("expected IsWord(%q) == true", w)
		}
		if !HasPrefix(w[:2]) {
			t.Errorf("expected HasPrefix(%q) == true", w[:2])
		}
	}

	// Lowercase and whitespace normalization.
	if !IsWord("  queen  ") {
		t.Error("expected trimmed lowercase word to match")
	}

	// Invalid / non-dictionary / excluded words.
	invalidWords := []string{
		"", "A", "TO", "123", "CAT!", "ZZZQQQ", "QWERTYUIOP",
		"FUCK", "SHIT", "BITCH", "ASSHOLE", "PORN",
	}
	for _, w := range invalidWords {
		if IsWord(w) {
			t.Errorf("expected IsWord(%q) == false", w)
		}
	}
}

func TestDictionaryConcurrentAccess(t *testing.T) {
	var wg sync.WaitGroup
	words := []string{"QUEST", "QUEEN", "BOARD", "SPARK", "QUIET", "STONE"}
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for _, w := range words {
				if !IsWord(w) {
					t.Errorf("concurrent IsWord(%q) returned false", w)
				}
				if !HasPrefix(w[:3]) {
					t.Errorf("concurrent HasPrefix(%q) returned false", w[:3])
				}
				if node, ok := StepString(Root(), w); !ok || !IsTerminal(node) {
					t.Errorf("concurrent StepString(%q) failed", w)
				}
			}
		}()
	}
	wg.Wait()
}
