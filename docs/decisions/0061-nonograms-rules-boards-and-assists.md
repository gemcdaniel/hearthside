# D61: Nonograms rules, curated + procedural boards, and assists

- **Status:** Confirmed
- **Date:** 2026-12-19

## Context

Phase 13 continues the `v2.3.0` multi-game expansion with **Nonograms** (Picross), adding a pure-logic picture deduction puzzle to Hearthside's offline-first Go/WASM plugin architecture.

## Decision

1. **Pure-Go Engine (`engine/nonograms`):** Standard-library-only Go module shared by `services/api` and compiled to Standard Go WASM (`nonograms-go.wasm`).
2. **Difficulties:** **Easy (5×5)**, **Medium (10×10)**, and **Hard (15×15)**.
3. **Curated + Procedural Library:** Combine a curated pack of recognizable, family-friendly pixel-art pictures (animals, food, nature, cozy objects—with the picture title revealed on win) with a deterministic procedural generator backed by a pure-Go iterative line-logic solver guaranteeing **100% unique, zero-guess, line-solvable boards**.
4. **Assists:** Optional per-profile **Flag Wrong Cell** assist (kid-friendly, configurable in **Settings -> Gameplay**, defaulting OFF for Medium/Hard) and automatic clue-dimming as row/column runs are completed (`EvaluateLineClues`).
5. **Ranking & Head-to-Head:** Ranked by **solve time (`elapsedMs ASC`)**; H2H Opponent Strip broadcasts spoiler-free completion percentage (`filledCorrect / totalFilled`, never cell coordinates).

## Consequences

- Both `services/api` and client WASM compute byte-for-byte identical Daily puzzles and authoritative solution verification.
- Zero guessing is ever required on any curated or procedurally generated board across 5×5, 10×10, and 15×15.
