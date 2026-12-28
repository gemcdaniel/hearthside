// Package chess implements pure-Go standard Chess (8x8), full legal-move generation
// with pin/self-check filtering, Castling, En Passant (including discovered-check rejection),
// Pawn Promotion, Checkmate/Stalemate/Insufficient Material/Threefold Repetition/50-Move Rule,
// Resign & Draw Offer/Accept/Decline, SAN move log, and alpha-beta + quiescence bot AI.
package chess

// EngineVersion identifies the Chess engine rules version.
const EngineVersion = "0.1.0-v3.2"

// Version returns the current Chess engine version.
func Version() string {
	return EngineVersion
}
