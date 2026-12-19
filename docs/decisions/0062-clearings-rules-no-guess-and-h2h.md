# D62: Clearings rules, no-guess guarantee, and H2H

- **Status:** Confirmed
- **Date:** 2026-12-19

## Context

Phase 14 continues the `v2.3.0` multi-game expansion with **Clearings** (No-Guess Minesweeper), adding a fast, pure-deduction spatial logic game to Hearthside's offline-first Go/WASM plugin architecture.

## Decision

1. **Pure-Go Engine (`engine/clearings`):** Standard-library-only Go module shared by `services/api` and compiled to Standard Go WASM (`clearings-go.wasm`).
2. **Difficulties:** **Easy (8×8, 10 mines)**, **Medium (12×12, 24 mines)**, and **Hard (16×16, 48 mines)**.
3. **100% No-Guess Guarantee:** Every Daily, Unlimited, and H2H board includes a deterministic **safe starting cell** (`startRow, startCol`) whose 3×3 neighborhood is mine-free so the opening tap always reveals a zero-neighbor clearing. A pure-Go logic solver (single-cell trivial rules + coupled subset/overlap constraint elimination + global remaining mine-count endgame rules) verifies every generated board is **100% solvable without ever guessing**.
4. **Controls & Chording:** Supports reveal, flag/unflag, and chording (tapping a satisfied numbered tile reveals its unflagged neighbors).
5. **Ranking & Head-to-Head:** Ranked by **solve time (`elapsedMs ASC`)**; H2H Opponent Strip broadcasts spoiler-free cleared percentage (`revealedSafe / totalSafe`, never mine or cell coordinates).

## Consequences

- Both `services/api` and client WASM compute byte-for-byte identical Daily puzzles and authoritative session verification.
- Eliminates frustrating 50/50 guessing endgames across all difficulties, making the game fair for both children and competitive family races.
