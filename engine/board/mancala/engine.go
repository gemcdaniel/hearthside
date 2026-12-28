// Package mancala implements pure-Go Mancala / Kalah (6 pits per side, 2 end stores),
// optional 3/4 stones-per-pit, optional opposite-pit capture, sequential sowing step tracking,
// extra turns, end-of-game sweep, tie handling, and alpha-beta minimax bot AI.
package mancala

// EngineVersion identifies the Mancala engine rules version.
const EngineVersion = "0.1.0-v3.2"

// Version returns the current Mancala engine version.
func Version() string {
	return EngineVersion
}
