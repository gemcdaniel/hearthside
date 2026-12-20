# D67: Go Fish Rules & Bot AI

- **Status:** Confirmed
- **Date:** 2026-12-20
- **Phase:** 19 (Go Fish)

## Context

Go Fish is the second playable card game built on `engine/cards` (D65), `@hearthside/card-table`, and `services/api/internal/cardrooms`. It must be warm, kid-friendly, deadlock-free, and playable both offline in WASM (Solo vs. CPU) and online in mixed Human + CPU multiplayer rooms.

## Decision

- **Players & Deal:** 2–4 players using `engine/cards.StandardDeck()`. Deal **7 cards** each for 2 players and **5 cards** each for 3–4 players; remaining cards form the draw `pond`.
- **Ask & Transfer:** On their turn, the active player asks an eligible opponent (`targetSeat`, holding `>= 1` card) for a `rank` they currently hold in their own hand.
  - **Hit:** All matching cards transfer immediately from `targetSeat` to the active player, any completed 4-of-a-kind books are scored immediately, and the active player **goes again**.
  - **Go Fish:** If `targetSeat` has none, the active player draws 1 card from the `pond` (if non-empty). If the drawn card matches the requested `rank` ("Fished your wish!"), the active player **goes again**; otherwise the turn advances clockwise to the next seat with cards (or able to draw).
- **Books & Empty Hands:** Any 4-of-a-kind is immediately laid down as a completed book (+1 point). If a player's hand empties while the `pond` is non-empty, they automatically draw 1 card so they stay in the game; if the `pond` is empty, they are skipped until all 13 books are completed.
- **Win Condition:** Game ends when all 13 books are completed (or no cards remain in play). Highest book count wins; ties are supported (`winnerSeats`).
- **Personality × Difficulty Bot AI:**
  - **Easy:** Random legal rank and eligible opponent.
  - **Medium:** Remembers the last 4 public asks to target opponents who recently asked for a held rank, favoring ranks with 2–3 cards in hand.
  - **Hard:** Tracks full public `askHistory` (scaled by `cfg.MemoryAccuracy`), prioritizes completing 3-of-a-kind books, targets opponents known to hold matching ranks, and applies `cfg.Traits` (`Aggression` → targets book leader; `WildcardBias` → occasional mix-up).
- **Hidden-Hand Secrecy:** `SnapshotForSeat` returns only `viewerSeat`'s private hand, legal moves, `pondCount`, `lastEvent`, and each seat's public `handCount` and completed `books`.

## Consequences

- `engine/gofish` depends only on `engine/cards` and the Go standard library, compiling cleanly to WebAssembly (`gofish-go.wasm`).
- `services/api/internal/cardrooms` registers the `"gofish"` `CardGameDriver` directly against `engine/gofish`.
