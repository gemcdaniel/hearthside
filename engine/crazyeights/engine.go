// Package crazyeights implements the pure-Go Hearthside Crazy Eights rules engine,
// personality-driven bot AI, and hidden-hand-safe seat snapshot helpers (D66).
package crazyeights

// EngineVersion reports the canonical Crazy Eights engine version.
const EngineVersion = "1.0.0"

// Version returns the canonical Crazy Eights engine version string.
func Version() string {
	return EngineVersion
}
