# D66: Crazy Eights Rules & Bot AI

- **Status:** Confirmed
- **Date:** 2026-12-20
- **Phase:** 18 (Crazy Eights)

## Context

Crazy Eights is the first playable card game built on top of `engine/cards` (D65), `@hearthside/card-table`, and `services/api/internal/cardrooms`. It must be kid-friendly, fast-paced, deadlock-free, and fully playable both offline in WASM (Solo vs. CPU) and online in mixed Human + CPU multiplayer rooms.

## Decision

- **Players & Deal:** 2–4 players using `engine/cards.StandardDeck()`. Deal **7 cards** each for 2 players and **5 cards** each for 3–4 players. Flip 1 non-Eight starter card to the discard pile (deterministically reshuffling if an `8` is flipped).
- **Play & Wild 8s:** A card is playable if it matches the `activeSuit`, matches the top discard rank, or is an `8` (wild). Playing an `8` requires declaring the new `activeSuit`.
- **Draw & Reshuffle:** When a player cannot (or chooses not to) play, they draw from the stock pile under `drawRule`:
  - `draw_one_then_pass` (default): draw 1 card, optionally play if legal, or pass.
  - `draw_until_playable`: draw until holding a playable card or the stock/reshuffle is exhausted, then play or pass.
  - When the stock empties, reshuffle all discard cards except the top card back into the stock. If both stock and reshuffle are empty, the turn passes cleanly without deadlocking.
- **Win & Scoring:** First player to empty their hand wins the round. If all players are blocked consecutively with an empty stock, the lowest remaining hand points wins: `8` = 50 pts, `J/Q/K` = 10 pts, `A` = 1 pt, `2–10` = face value.
- **Personality × Difficulty Bot AI:**
  - **Easy:** Random legal non-8 card when available (occasionally playing an 8 early); random suit when declaring an 8.
  - **Medium:** Prefers shedding high-point cards (`K/Q/J/10`) and matching suits; saves `8`s until needed and declares its most-held suit.
  - **Hard:** Tracks opponent draw/pass events to infer void suits, saves `8`s for critical blocks (especially when an opponent is at 1–2 cards), and applies `cfg.Traits` (`WildcardBias`, `DefensiveBias`, `Aggression`) to disrupt leaders and steer into opponent-void suits.
- **Hidden-Hand Secrecy:** `SnapshotForSeat` returns only `seatIndex`'s private hand, legal moves, top discard, `activeSuit`, stock count, and each seat's `handCount`—never another seat's hidden cards.

## Consequences

- `engine/crazyeights` depends solely on `engine/cards` and the Go standard library, compiling cleanly to WebAssembly (`crazyeights-go.wasm`).
- `services/api/internal/cardrooms` registers the `"crazyeights"` `CardGameDriver` directly against `engine/crazyeights`.
