// Package trail implements Hearthside's pure-Go Wonder Trail board game engine.
package trail

// EngineVersion identifies the Wonder Trail rules engine version.
const EngineVersion = "0.1.0-v3.3"

// Version returns the Wonder Trail engine version string.
func Version() string {
	return EngineVersion
}
