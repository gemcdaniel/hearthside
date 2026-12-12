# D57: Head-to-Head word races

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Phase 9 delivered real-time 2–4 player Head-to-Head races for Sudoku via `services/api/internal/rooms` (D48–D52). Wordtiles matches naturally lend themselves to the same private-room race experience when generalized cleanly across games.

## Decision

Generalize `services/api/internal/rooms` with `gameId` (`sudoku` | `wordtiles`) to host 2–4 player Head-to-Head Wordtiles races:

- **Spoiler-free Opponent Strip:** Broadcast only player identity (`profileId`, `nickname`, `avatarId`, `accentColor`, `isChild`), connection state, guess count, and live color-pip grid pattern (`absent`/`present`/`correct`)—never guessed letters or the secret word(s).
- **Official Podium Ranking:** Rank finishers by **fewest guesses**, using **verified server elapsed solve time as the tie-breaker**; players who exhaust their guess budget are recorded cleanly as **DNF**.

## Consequences

- Wordtiles reuses Hearthside's existing room codes, `lobby -> countdown -> playing -> finished` state machine, 60-second disconnect grace window, and rematch flow without building a second WebSocket server.
- Sharing only row pip patterns lets families watch each other's excitement live ("she almost has it!") with zero spoilers.
