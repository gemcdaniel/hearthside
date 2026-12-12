# D53: Pure-Go Wordtiles engine and tiered dictionaries

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Phase 10 introduces **Wordtiles + Variations** as Hearthside's second game plugin. Keeping word validation, puzzle generation, and guess evaluation deterministic across offline PWA devices and the authoritative Go backend avoids duplicating tricky duplicate-letter edge cases or shipping divergent word lists between client and server.

## Decision

- Create `engine/wordtiles` as a standalone pure-Go standard-library module (`CGO_ENABLED=0`) shared by `services/api` and compiled to Standard Go WASM (`wordtiles-go.wasm`) for offline browser/PWA play.
- Bundle embedded tiered ASCII word lists using `//go:embed`:
  - **4-letter:** Curated kid-friendly everyday Answers plus a curated kid-friendly Valid Guess superset (zero profanity, slurs, or obscure jargon).
  - **5-letter** and **6-letter:** Full standard English Wordle-style dictionaries pairing curated common Answers with comprehensive standard English Valid Guess supersets.
- Implement standard two-pass duplicate-letter evaluation: exact green matches consume target letter counts first; misplaced yellow matches consume remaining unconsumed target counts left to right.

## Consequences

- Offline clients and the home server evaluate every guess and select every Daily word with identical, zero-network determinism.
- Word list provenance and kid-safety filters remain self-contained and verifiable in `engine/wordtiles/dict`.
