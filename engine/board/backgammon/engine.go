// Package backgammon implements pure-Go Backgammon (24 points, 15 checkers/player),
// authoritative PRNG dice rolling with doubles (4 moves), opening-roll tiebreaker,
// mandatory bar re-entry, hitting blots, must-use-both & must-use-higher-die enforcement,
// bearing off with highest-point overshoot, automatic blocked-turn pass,
// Standard/Gammon/Backgammon match scoring, optional doubling cube, and heuristic bot AI.
package backgammon

// EngineVersion identifies the Backgammon engine rules version.
const EngineVersion = "0.1.0-v3.2"

// Version returns the current Backgammon engine version.
func Version() string {
	return EngineVersion
}
