// Package euchre implements pure-Go 2v2 Euchre rules, Right/Left Bower effective-suit
// logic, two-round trump calling with Stick the Dealer, Going Alone, personality-driven
// bot AI, and hidden-hand-safe snapshots (D65, D69).
package euchre

// EngineVersion identifies the Euchre rules and bot engine version.
const EngineVersion = "1.0.0"

// DefaultTargetScore is the standard winning team score in Euchre.
const DefaultTargetScore = 10

// Version returns the current Euchre engine version string.
func Version() string {
	return EngineVersion
}
