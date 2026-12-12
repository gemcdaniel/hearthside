# D50: Spoiler-free live progress

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Racing players should feel the excitement of seeing peers advance toward the finish line without leaking cell placements, hints, or puzzle solutions over the wire.

## Decision

Active room broadcasts include only player display identity (`profileId`, `nickname`, `avatarId`, `accentColor`, `isChild`), connection state, ready/finish status, and clamped completion percentage (`0–100`)—never board digits, cell coordinates, candidate notes, or the canonical solution.

## Consequences

- Browser DevTools inspection and WebSocket traffic never expose another player's moves or the puzzle's solution.
- Clients compute local filled counts and transmit only throttled `filledCount` (`0..81`) updates to the server.
