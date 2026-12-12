# D55: Plugin architecture proof

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

A central architectural goal of Hearthside (D17, AGENTS.md) is proving that new games plug cleanly into `apps/web` through `packages/game-core` without polluting the shell with game-specific rules, board logic, or state shapes.

## Decision

Keep `apps/web` completely free of word-game rules, dictionaries, or Wordtiles internals. Extend `packages/game-core` only with generic, multi-game capabilities (such as game-agnostic daily slots, Head-to-Head `gameId` abstractions, or generic challenge hooks) that any future game can reuse.

## Consequences

- Adding `games/wordtiles` validates the plugin isolation boundary before Phase 10 expands further or Phase 11+ games are built.
- Shared shell features (profiles, themes, audio, cloud sync, leaderboards, and H2H lobbies) work uniformly across both Sudoku and Wordtiles.
