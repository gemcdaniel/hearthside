// Package reversi implements pure-Go Reversi / Othello (8x8),
// full 8-direction bracketing & flips, automatic forced pass detection,
// Cross & Parallel openings, tie handling, and alpha-beta bot AI.
package reversi

// EngineVersion identifies the Reversi engine rules version.
const EngineVersion = "0.1.0-v3.1"

// Version returns the current Reversi engine version.
func Version() string {
	return EngineVersion
}
