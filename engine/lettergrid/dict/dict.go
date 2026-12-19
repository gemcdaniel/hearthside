// Package dict embeds Hearthside's family-safe Lettergrid English dictionary (D60)
// and exposes a sync.Once-initialized compact CSR prefix trie for fast word lookups,
// prefix pruning, and board solving.
package dict

import (
	"bufio"
	"bytes"
	"compress/gzip"
	_ "embed"
	"strings"
	"sync"
)

// MinDictWordLen is the shortest word length stored in the embedded dictionary.
const MinDictWordLen = 3

// MaxDictWordLen is the longest word length stored in the embedded dictionary.
const MaxDictWordLen = 16

//go:embed words.txt.gz
var wordsGzip []byte

type trieNode struct {
	edgeStart uint32
	edgeCount uint8
	isWord    bool
}

type trieEdge struct {
	ch     byte
	target uint32
}

type compactTrie struct {
	nodes     []trieNode
	edges     []trieEdge
	wordCount int
}

type buildNode struct {
	children []buildEdge
	isWord   bool
}

type buildEdge struct {
	ch     byte
	target uint32
}

var (
	trieOnce sync.Once
	trieData compactTrie
)

func ensureLoaded() *compactTrie {
	trieOnce.Do(func() {
		trieData = buildTrieFromGzip(wordsGzip)
	})
	return &trieData
}

func buildTrieFromGzip(gzBytes []byte) compactTrie {
	gr, err := gzip.NewReader(bytes.NewReader(gzBytes))
	if err != nil {
		return compactTrie{nodes: []trieNode{{}}}
	}
	defer func() {
		_ = gr.Close()
	}()

	buildNodes := make([]buildNode, 1, 260_000)
	totalEdges := 0
	wordCount := 0

	scanner := bufio.NewScanner(gr)
	for scanner.Scan() {
		raw := scanner.Bytes()
		if len(raw) < MinDictWordLen || len(raw) > MaxDictWordLen {
			continue
		}
		curr := uint32(0)
		valid := true
		for i := range len(raw) {
			ch := raw[i]
			if ch < 'A' || ch > 'Z' {
				valid = false
				break
			}
			// Since words.txt.gz is strictly sorted lexicographically, a matching edge (if any)
			// is always the last child edge of curr.
			children := buildNodes[curr].children
			if n := len(children); n > 0 && children[n-1].ch == ch {
				curr = children[n-1].target
				continue
			}
			nextIdx := uint32(len(buildNodes))
			buildNodes = append(buildNodes, buildNode{})
			buildNodes[curr].children = append(buildNodes[curr].children, buildEdge{
				ch:     ch,
				target: nextIdx,
			})
			totalEdges++
			curr = nextIdx
		}
		if valid && !buildNodes[curr].isWord {
			buildNodes[curr].isWord = true
			wordCount++
		}
	}

	nodes := make([]trieNode, len(buildNodes))
	edges := make([]trieEdge, 0, totalEdges)
	for i := range buildNodes {
		children := buildNodes[i].children
		start := uint32(len(edges))
		for _, e := range children {
			edges = append(edges, trieEdge(e))
		}
		nodes[i] = trieNode{
			edgeStart: start,
			edgeCount: uint8(len(children)),
			isWord:    buildNodes[i].isWord,
		}
	}

	return compactTrie{
		nodes:     nodes,
		edges:     edges,
		wordCount: wordCount,
	}
}

func (t *compactTrie) step(nodeIdx uint32, ch byte) (uint32, bool) {
	if int(nodeIdx) >= len(t.nodes) {
		return 0, false
	}
	node := t.nodes[nodeIdx]
	lo := int(node.edgeStart)
	hi := lo + int(node.edgeCount) - 1
	// Edges are strictly sorted ascending by ch.
	for lo <= hi {
		mid := int(uint(lo+hi) >> 1)
		c := t.edges[mid].ch
		if c == ch {
			return t.edges[mid].target, true
		}
		if c < ch {
			lo = mid + 1
		} else {
			hi = mid - 1
		}
	}
	return 0, false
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
	for i := range len(trimmed) {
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

// Root returns the root node index of the compact prefix trie.
func Root() uint32 {
	ensureLoaded()
	return 0
}

// Step advances the trie cursor from node by a single uppercase ASCII byte ch.
func Step(node uint32, ch byte) (uint32, bool) {
	t := ensureLoaded()
	return t.step(node, ch)
}

// StepString advances the trie cursor from node by each uppercase ASCII byte in s (e.g. "QU").
func StepString(node uint32, s string) (uint32, bool) {
	t := ensureLoaded()
	curr := node
	for i := range len(s) {
		next, ok := t.step(curr, s[i])
		if !ok {
			return 0, false
		}
		curr = next
	}
	return curr, true
}

// IsTerminal reports whether node represents a complete dictionary word.
func IsTerminal(node uint32) bool {
	t := ensureLoaded()
	if int(node) >= len(t.nodes) {
		return false
	}
	return t.nodes[node].isWord
}

// IsWord reports whether word (case-insensitive, trimmed) is present in the dictionary.
func IsWord(word string) bool {
	norm, ok := NormalizeWord(word)
	if !ok || len(norm) < MinDictWordLen || len(norm) > MaxDictWordLen {
		return false
	}
	t := ensureLoaded()
	node, exists := StepString(0, norm)
	return exists && t.nodes[node].isWord
}

// HasPrefix reports whether at least one dictionary word starts with prefix.
func HasPrefix(prefix string) bool {
	norm, ok := NormalizeWord(prefix)
	if !ok || len(norm) > MaxDictWordLen {
		return false
	}
	_, exists := StepString(0, norm)
	return exists
}

// WordCount returns the total number of words loaded in the embedded dictionary.
func WordCount() int {
	return ensureLoaded().wordCount
}
