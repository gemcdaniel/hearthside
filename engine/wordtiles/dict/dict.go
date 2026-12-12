// Package dict embeds Hearthside's tiered Wordtiles dictionaries (D53) and provides
// zero-allocation binary-search lookup and word normalization.
package dict

import (
	_ "embed"
	"sort"
	"strings"
)

//go:embed answers_4.txt
var answers4Raw string

//go:embed guesses_4.txt
var guesses4Raw string

//go:embed answers_5.txt
var answers5Raw string

//go:embed guesses_5.txt
var guesses5Raw string

//go:embed answers_6.txt
var answers6Raw string

//go:embed guesses_6.txt
var guesses6Raw string

type wordTable struct {
	raw    string
	stride int
	count  int
}

func newWordTable(raw string, wordLen int) wordTable {
	stride := wordLen + 1
	if stride <= 1 || len(raw) == 0 {
		return wordTable{stride: stride}
	}
	return wordTable{
		raw:    raw,
		stride: stride,
		count:  len(raw) / stride,
	}
}

func (t wordTable) at(index int) string {
	start := index * t.stride
	return t.raw[start : start+t.stride-1]
}

func (t wordTable) contains(normalized string) bool {
	if len(normalized) != t.stride-1 || t.count == 0 {
		return false
	}
	idx := sort.Search(t.count, func(i int) bool {
		return t.at(i) >= normalized
	})
	return idx < t.count && t.at(idx) == normalized
}

var (
	answers4 = newWordTable(answers4Raw, 4)
	guesses4 = newWordTable(guesses4Raw, 4)
	answers5 = newWordTable(answers5Raw, 5)
	guesses5 = newWordTable(guesses5Raw, 5)
	answers6 = newWordTable(answers6Raw, 6)
	guesses6 = newWordTable(guesses6Raw, 6)
)

func tablesForLength(length int) (answers wordTable, guesses wordTable, ok bool) {
	switch length {
	case 4:
		return answers4, guesses4, true
	case 5:
		return answers5, guesses5, true
	case 6:
		return answers6, guesses6, true
	default:
		return wordTable{}, wordTable{}, false
	}
}

// NormalizeWord trims surrounding whitespace, converts ASCII letters to uppercase,
// and reports whether the result is non-empty and strictly ASCII A-Z.
func NormalizeWord(raw string) (string, bool) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", false
	}
	var b strings.Builder
	b.Grow(len(trimmed))
	for i := 0; i < len(trimmed); i++ {
		ch := trimmed[i]
		if ch >= 'a' && ch <= 'z' {
			ch -= 'a' - 'A'
		}
		if ch < 'A' || ch > 'Z' {
			return "", false
		}
		b.WriteByte(ch)
	}
	return b.String(), true
}

// IsValidGuess reports whether word is a valid dictionary guess for the given word length (4, 5, or 6).
func IsValidGuess(length int, word string) bool {
	_, guesses, ok := tablesForLength(length)
	if !ok {
		return false
	}
	norm, valid := NormalizeWord(word)
	if !valid || len(norm) != length {
		return false
	}
	return guesses.contains(norm)
}

// IsValidAnswer reports whether word belongs to the answer dictionary for the given word length (4, 5, or 6).
func IsValidAnswer(length int, word string) bool {
	answers, _, ok := tablesForLength(length)
	if !ok {
		return false
	}
	norm, valid := NormalizeWord(word)
	if !valid || len(norm) != length {
		return false
	}
	return answers.contains(norm)
}

// AnswerCount returns the number of curated answers available for the given word length (4, 5, or 6).
func AnswerCount(length int) int {
	answers, _, ok := tablesForLength(length)
	if !ok {
		return 0
	}
	return answers.count
}

// AnswerAt returns the sorted answer at index for the given word length.
func AnswerAt(length, index int) (string, bool) {
	answers, _, ok := tablesForLength(length)
	if !ok || index < 0 || index >= answers.count {
		return "", false
	}
	return answers.at(index), true
}

// GuessCount returns the number of valid guesses available for the given word length (4, 5, or 6).
func GuessCount(length int) int {
	_, guesses, ok := tablesForLength(length)
	if !ok {
		return 0
	}
	return guesses.count
}

// GuessAt returns the sorted valid guess at index for the given word length.
func GuessAt(length, index int) (string, bool) {
	_, guesses, ok := tablesForLength(length)
	if !ok || index < 0 || index >= guesses.count {
		return "", false
	}
	return guesses.at(index), true
}
