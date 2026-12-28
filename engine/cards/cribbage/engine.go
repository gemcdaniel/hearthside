// Package cribbage implements pure-Go Cribbage rules (2p, 3p, and 4p 2v2 partnerships),
// exact itemized hand & pegging scoring, Skunk/Double Skunk tracking, personality x
// difficulty CPU bots, and hidden-hand-safe snapshots.
package cribbage

// EngineVersion identifies the Cribbage engine rules version.
const EngineVersion = "0.1.0-v3.1"

// Version returns the current Cribbage engine version.
func Version() string {
	return EngineVersion
}
