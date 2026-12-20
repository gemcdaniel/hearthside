// Package hearts implements pure-Go Hearts rules, pass-3 rotation, Shoot the Moon
// scoring, personality-driven bot AI, and hidden-hand-safe snapshots (D65, D68).
package hearts

// EngineVersion identifies the Hearts rules and bot engine version.
const EngineVersion = "1.0.0"

// DefaultTargetScore is the standard cumulative score threshold that ends a Hearts match.
const DefaultTargetScore = 100

// Version returns the current Hearts engine version string.
func Version() string {
	return EngineVersion
}
