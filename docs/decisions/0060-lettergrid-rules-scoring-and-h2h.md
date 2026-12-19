# D60: Lettergrid rules, scoring, and Head-to-Head

- **Status:** Confirmed
- **Date:** 2026-12-19

## Context

Phase 12 continues the `v2.3.0` multi-game expansion with **Lettergrid**, a fast-paced Boggle-style word-hunt game proving that Hearthside's pure-Go/WASM plugin architecture supports real-time timer-driven path games alongside turn-based and grid-search puzzles.

## Decision

1. **Pure-Go Engine (`engine/lettergrid`):** Standard-library-only Go module shared by `services/api` and compiled to Standard Go WASM (`lettergrid-go.wasm`). Embeds a compact, family-safe English dictionary (lengths 3–16) with a `sync.Once`-initialized CSR prefix trie for instant prefix pruning and board solving.
2. **Difficulty Tiers & Classic Dice:**
   - **Easy (4×4):** 3-letter minimum, 2-minute (120s) timer, classic 16-die English letter-cube distribution (`QU` tile counts as 2 letters).
   - **Hard (5×5):** 4-letter minimum, 3-minute (180s) timer, classic 25-die English letter-cube distribution (`QU` tile counts as 2 letters).
3. **Adjacency & Paths:** 8-directional adjacency (horizontal, vertical, diagonal); each cell may be used at most once per word.
4. **Scoring:** Standard length-based scoring: `3–4` letters = `1` pt, `5` = `2` pts, `6` = `3` pts, `7` = `5` pts, `8+` = `11` pts.
5. **Board Quality & Post-Game:** Deterministic generation runs the prefix-trie DFS solver to reject dead boards (`>= 25` valid words on 4×4, `>= 35` valid words on 5×5) and powers the post-game **All Possible Words** breakdown.
6. **Ranking & Head-to-Head:** Ranked by **total score (`score DESC`)**, then **word count (`wordsFound DESC`)**. Timed H2H matches share the exact same board and server timer, broadcast spoiler-free live score and word count on the Opponent Strip, and display a unique-words breakdown on the Match Podium.

## Consequences

- Both `services/api` and client WASM compute byte-for-byte identical Daily boards and authoritative scores.
- Every submitted word or path is verified against the board and dictionary server-side without trusting client-claimed scores.
