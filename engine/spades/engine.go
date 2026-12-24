// Package spades implements pure-Go 2v2 Spades rules, Nil bidding, bags/sandbagging
// penalties, breaking Spades, personality-driven bot AI, and hidden-hand-safe
// snapshots (D65, D70).
package spades

// EngineVersion identifies the Spades rules and bot engine version.
const EngineVersion = "1.0.0"

// DefaultTargetScore is the standard winning team score in Spades.
const DefaultTargetScore = 500

// Version returns the current Spades engine version string.
func Version() string {
	return EngineVersion
}
