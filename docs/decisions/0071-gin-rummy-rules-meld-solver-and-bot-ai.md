# D71: Gin Rummy Rules, Optimal Meld Solver, Knock/Gin/Undercut & Bot AI

- **Status:** Confirmed
- **Date:** 2026-12-23
- **Phase:** 23 (Gin Rummy & v3.0.0 Sign-Off)

## Context

Gin Rummy is the sixth and final card game of the `v3.0.0` Card Table collection, built on `engine/cards` (D65), `@hearthside/card-table`, and `services/api/internal/cardrooms`. It introduces exact optimal meld partitioning, chained lay-offs, Knock/Gin/Big Gin/Undercut scoring, and 1v1 discard tracking.

## Decision

- **Players & Deal:** Fixed **2 players (`1v1`)** using `engine/cards.StandardDeck()`. Deal **10 cards** each; flip 1 card face-up (`upcard`) to start the discard pile; remaining **31 cards** form the `stock`. Non-dealer acts first.
- **Turn Flow:**
  - **First-Turn Upcard Pass (`first_draw`):** Non-dealer may take the `upcard` (`draw_discard`) or `pass_upcard`; if passed, dealer may take it or `pass_upcard`; if both pass, non-dealer enters `draw` (must draw from `stock`).
  - **Standard Turn (`draw` → `discard`):** Active player draws 1 card from `stock` or top of `discard`, then either discards 1 card (`discard`), **Knocks** (`knock { card }` when post-discard optimal deadwood `<= 10`), declares **Gin** (`knock { card }` with `0` deadwood), or declares **Big Gin** (`knock` with no discard when all 11 cards form valid melds with `0` deadwood).
  - **Anti-Re-Discard:** A player who draws from `discard` cannot immediately discard that exact same card on the same turn.
  - **Stock Exhaustion (Wall):** If `stock` has `<= 2` cards remaining and the active player discards without knocking, the hand ends immediately as a **Draw** (`wall_draw`, `0` points to either player).
- **Melds, Deadwood & Lay-Offs:**
  - Valid melds are **Sets** (3 or 4 cards of the same rank) and **Runs** (3+ consecutive cards of the same suit; Ace is low only: `A-2-3` valid, `Q-K-A` invalid).
  - Deadwood values: `A` = `1`, `2..10` = face value, `J/Q/K` = `10`.
  - **Optimal Meld Partitioning:** `EvaluateHand` uses exact backtracking over disjoint meld bitmasks to minimize total deadwood.
  - **Lay-Offs & Scoring:** No lay-offs on **Gin** (`+25 + defenderDW`) or **Big Gin** (`+31 + defenderDW`). On a standard **Knock** (`1..10` deadwood), defender's deadwood iteratively lays off onto knocker's melds (extending 3-card sets to 4 or extending runs at either end). If `knockerDW < defenderDW`, knocker scores `defenderDW - knockerDW`; otherwise **Undercut!** defender scores `+25 + (knockerDW - defenderDW)`.
- **Match End:** First player to reach or exceed `targetScore` (default `100`, optional `50`) wins.
- **Hidden-Hand Secrecy:** `SnapshotForSeat` exposes only `viewerSeat`'s hand, `selfEval`, legal actions, top `discardCard`, `stockCount`, `scores`, and opponent's `handCount` during play.

## Consequences

- `engine/ginrummy` depends only on `engine/cards` and the Go standard library, compiling cleanly to WebAssembly (`ginrummy-go.wasm`).
- `services/api/internal/cardrooms` registers the `"ginrummy"` `CardGameDriver` directly against `engine/ginrummy`.
