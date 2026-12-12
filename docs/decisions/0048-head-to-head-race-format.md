# D48: Head-to-head race format

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Phase 9 introduces real-time multiplayer Sudoku across family devices (D14). Sharing edits on a single board creates accidental overwrites, note clashes, and turn confusion for younger players, whereas racing independently lets every player solve cleanly with their own notes and assist toggles.

## Decision

Live multiplayer Sudoku runs as a **2–4 player head-to-head race** in which all seated players solve the exact same freshly generated puzzle (`SymmetryMixed`, using `DefaultEasyMinClues` for Easy) independently on their own devices—no shared-board co-op.

## Consequences

- Each player keeps their full solo Sudoku ergonomics (notes, auto-show, duplicate conflict checks) without stepping on peers.
- Server state per match stays lightweight because cell-level edits never need conflict-free replication across devices.
