// Package checkers implements pure-Go Checkers / Draughts (8x8 dark squares),
// single and multi-jump capture chains, automatic kinging, optional Forced Jump &
// Flying Kings house rules, 40-move draw detection, and alpha-beta bot AI.
package checkers

// EngineVersion identifies the Checkers engine rules version.
const EngineVersion = "0.1.0-v3.1"

// Version returns the current Checkers engine version.
func Version() string {
	return EngineVersion
}
