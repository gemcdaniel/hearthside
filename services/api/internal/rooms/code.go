// Package rooms manages in-memory real-time head-to-head Sudoku race rooms,
// authoritative puzzle generation, spoiler-free progress broadcasts, and reconnect grace windows.
package rooms

import (
	"crypto/rand"
	"fmt"
	"strings"
)

// RoomCodeLength is the canonical length of private room codes.
const RoomCodeLength = 6

// RoomCodeAlphabet excludes ambiguous characters (0, O, 1, I, L) per D49.
const RoomCodeAlphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"

// GenerateRoomCode returns a cryptographically random 6-character unambiguous uppercase code.
func GenerateRoomCode() (string, error) {
	const n = len(RoomCodeAlphabet)
	const maxUnbiased = 256 - (256 % n)

	var out [RoomCodeLength]byte
	var buf [1]byte
	for i := range RoomCodeLength {
		for {
			if _, err := rand.Read(buf[:]); err != nil {
				return "", fmt.Errorf("generate room code: %w", err)
			}
			if int(buf[0]) < maxUnbiased {
				out[i] = RoomCodeAlphabet[int(buf[0])%n]
				break
			}
		}
	}
	return string(out[:]), nil
}

// NormalizeCode trims spaces/hyphens, uppercases, and validates a 6-character room code.
func NormalizeCode(raw string) (string, error) {
	cleaned := strings.ToUpper(strings.TrimSpace(raw))
	cleaned = strings.ReplaceAll(cleaned, " ", "")
	cleaned = strings.ReplaceAll(cleaned, "-", "")
	if len(cleaned) != RoomCodeLength {
		return "", ErrInvalidRoomCode
	}
	for i := range len(cleaned) {
		if strings.IndexByte(RoomCodeAlphabet, cleaned[i]) < 0 {
			return "", ErrInvalidRoomCode
		}
	}
	return cleaned, nil
}
