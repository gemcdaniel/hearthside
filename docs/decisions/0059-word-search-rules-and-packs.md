# D59: Word Search rules and themed packs

- **Status:** Confirmed
- **Date:** 2026-12-13

## Context

Phase 11 kicks off the `v2.3.0` multi-game expansion (Word Search, Lettergrid, Nonograms, Clearings, Crowns). Word Search needs kid-friendly progression on smaller grids, richer directional challenge on larger grids, family-safe themed word lists, deterministic Daily parity between the Go API and client WASM, and authoritative server verification for leaderboards and Head-to-Head races.

## Decision

1. **Pure-Go Engine (`engine/wordsearch`):** Standard-library-only Go module shared by `services/api` and compiled to Standard Go WASM (`wordsearch-go.wasm`).
2. **Difficulty Tiers:**
   - **Easy (8×8):** 6–8 words, horizontal left-to-right and vertical top-to-bottom only (kid-friendly).
   - **Medium (10×10):** 10–12 words, horizontal, vertical, and forward diagonals.
   - **Hard (12×12):** 12–15 words, all 8 directions including backwards and reverse diagonals.
3. **Themed Packs & Daily Parity:** Embed curated family-safe themed packs (_Animals_, _Kitchen_, _Space_, _Nature_, _Sports_, _Ocean_, _Music_, _Seasons_, _Home_, _Travel_) plus a _General_ fallback/mix pack, with deterministic Daily `(YYYY-MM-DD, difficulty, engineVersion)` theme and grid generation across Go and WASM.
4. **Ranking & Head-to-Head:** Rank leaderboards and H2H podiums by **solve time (`elapsedMs ASC`)**; H2H Opponent Strip broadcasts spoiler-free words-found progress (`foundCount / totalWords`, never word coordinates).

## Consequences

- Children can enjoy approachable 8×8 left-to-right/top-to-bottom puzzles while adults and older kids get full 8-direction 12×12 challenges.
- Server-side `VerifySession` replays submitted line selections against the canonical puzzle without trusting client-claimed completion.
