// Package gofish implements the pure-Go Hearthside Go Fish rules engine,
// ask-history memory bot AI, and hidden-hand-safe seat snapshot helpers (D67).
package gofish

// EngineVersion reports the canonical Go Fish engine version.
const EngineVersion = "1.0.0"

// Version returns the canonical Go Fish engine version string.
func Version() string {
	return EngineVersion
}
