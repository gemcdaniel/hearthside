// Package connectfour implements pure-Go Connect Four (standard 7x6 and wide 8x7),
// exact winning-line detection, draw detection, personality x difficulty alpha-beta AI,
// and JSON serialization for WebAssembly and authoritative multiplayer rooms.
package connectfour

// EngineVersion identifies the Connect Four engine rules version.
const EngineVersion = "0.1.0-v3.1"

// Version returns the current Connect Four engine version.
func Version() string {
	return EngineVersion
}
