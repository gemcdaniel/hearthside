// Package rummy500 implements pure-Go Rummy 500 (2–4 players, optional Jokers,
// fanned discard pickup with mandatory meld enforcement, layoffs onto any table meld,
// Rummy bonus, cumulative scoring, tie detection, and personality x difficulty CPU bots).
package rummy500

// EngineVersion identifies the Rummy 500 engine rules version.
const EngineVersion = "0.1.0-v3.1"

// Version returns the current Rummy 500 engine version.
func Version() string {
	return EngineVersion
}
