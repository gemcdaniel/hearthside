// Package yacht implements Hearthside's pure-Go Yacht Dice rules engine.
package yacht

// EngineVersion identifies the Yacht Dice rules engine version.
const EngineVersion = "0.1.0-v3.3"

// Version returns the Yacht Dice engine version string.
func Version() string {
	return EngineVersion
}
