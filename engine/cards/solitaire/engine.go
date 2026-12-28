// Package solitaire implements the pure-Go Klondike Solitaire rules engine,
// deterministic Daily Deal generator, hint solver, and auto-complete cascade.
package solitaire

// EngineVersion identifies the Hearthside Klondike Solitaire rules engine build.
const EngineVersion = "3.2.0-solitaire"

// Version returns the semantic version string of the Solitaire engine.
func Version() string {
	return EngineVersion
}
