// Package farkle implements Hearthside's pure-Go 6-dice Farkle rules engine.
package farkle

// EngineVersion identifies the Farkle rules engine version.
const EngineVersion = "0.1.0-v3.3"

// Version returns the Farkle engine version string.
func Version() string {
	return EngineVersion
}
