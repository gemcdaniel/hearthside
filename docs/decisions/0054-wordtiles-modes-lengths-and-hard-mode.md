# D54: Wordtiles modes, lengths, and Hard Mode

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Younger children enjoy shorter 4-letter words, casual players expect classic 5-letter Wordle, older/advanced family members enjoy 6-letter challenges and multi-board Quordle, and replayable daily vs. practice play requires deterministic seeding parity matching Sudoku (D22, D28).

## Decision

Support four Wordtiles modes with fixed guess limits, optional per-profile **Hard Mode**, and deterministic seeding:

- **4-letter** (6 guesses)
- **5-letter** (6 guesses)
- **6-letter** (6 guesses)
- **Quordle** (4 simultaneous distinct 5-letter boards, 9 guesses total)
- **Hard Mode (per-profile toggle):** Once enabled, subsequent guesses must keep every revealed green (`Correct`) letter locked in its column and reuse every revealed yellow (`Present`) letter at least up to the highest revealed `(Correct + Present)` count per letter seen in any prior guess.
- **Daily & Unlimited/Practice:** Deterministic `DailyPuzzle(date, mode)` seeded from `(YYYY-MM-DD, mode, engineVersion)` plus seeded `PracticePuzzle(seed, mode)`.

## Consequences

- Each profile chooses its preferred difficulty mode and Hard Mode rule independently.
- Server leaderboard and H2H verification can deterministically replay any session's guesses against its mode and `hardMode` flag.
