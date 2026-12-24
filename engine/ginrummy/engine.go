// Package ginrummy implements pure-Go 1v1 Gin Rummy rules, an exact optimal meld and
// deadwood solver, chained lay-offs, Knock/Gin/Big Gin/Undercut scoring, personality-driven
// bot AI, and hidden-hand-safe snapshots (D65, D71).
package ginrummy

// EngineVersion identifies the Gin Rummy rules and bot engine version.
const EngineVersion = "1.0.0"

// DefaultTargetScore is the standard winning score in Gin Rummy.
const DefaultTargetScore = 100

// Version returns the current Gin Rummy engine version string.
func Version() string {
	return EngineVersion
}
