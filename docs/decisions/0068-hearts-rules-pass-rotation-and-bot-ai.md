# D68: Hearts Rules, Pass Rotation, Shoot the Moon & Bot AI

- **Status:** Confirmed
- **Date:** 2026-12-20
- **Phase:** 20 (Hearts)

## Context

Hearts is the third playable card game built on `engine/cards` (D65), `@hearthside/card-table`, and `services/api/internal/cardrooms`. It introduces trick-taking, a simultaneous hidden pass-3 phase, broken-hearts rules, and Shoot the Moon scoring.

## Decision

- **Players & Deal:** Fixed **4 players** using `engine/cards.StandardDeck()` (13 cards each).
- **Pass-3 Rotation:** Cycles every 4 hands: `left` (hand 1) → `right` (hand 2) → `across` (hand 3) → `hold` / no-pass (hand 4). All 4 seats select 3 distinct cards simultaneously before cards are exchanged and revealed only to their recipients.
- **Trick Play:**
  - The holder of the `2♣` leads Trick 1 with the `2♣`.
  - Players must follow the lead suit if able.
  - No point cards (Hearts or `Q♠`) may be played on Trick 1 unless the player holds only point cards.
  - Hearts cannot be led until Hearts are broken (a Heart has been played on an earlier trick) or the leader holds only Hearts.
  - The highest card of the lead suit wins the trick and leads the next trick.
- **Scoring & Shoot the Moon:** Each Heart = `1` pt; `Q♠` = `13` pts (`26` pts per hand). If a single player captures all `26` points in a hand (**Shoot the Moon**), that player scores `0` and all three opponents receive `+26` points.
- **Match End:** Match ends after any hand where at least one player reaches or exceeds `targetScore` (default `100`, optional `50` for quick games). Lowest cumulative score wins (ties supported).
- **Personality × Difficulty Bot AI:**
  - **Easy:** Passes 3 high cards with randomness; plays random legal cards with basic avoidance of winning `Q♠`.
  - **Medium:** Prioritizes shedding `Q♠`, `A♠`/`K♠` (when short on spades), high Hearts, or voiding short suits. Ducks under the highest lead-suit card when possible, dumps `Q♠`/highest Heart when void, and avoids leading high spades while `Q♠` is out.
  - **Hard:** Tracks played `Q♠` and Hearts, flushes `Q♠` with low spades when safe, evaluates Shoot the Moon opportunities weighted by `Aggression` and `RiskTolerance`, and actively blocks an opponent who has captured `>= 13` points with no other seat taking points.
- **Hidden-Hand & Pass Privacy:** `SnapshotForSeat` exposes only `viewerSeat`'s hand, `ReceivedPass`, `LegalCards`, `HasSubmittedPass`, and public table state (`currentTrick`, `lastTrick`, `heartsBroken`, `handPoints`, `totalScores`, `handCount`). Pending pass selections are never exposed.

## Consequences

- `engine/hearts` depends only on `engine/cards` and the Go standard library, compiling cleanly to WebAssembly (`hearts-go.wasm`).
- `services/api/internal/cardrooms` supports optional `MultiSeatGameState` (`CanSeatAct`) so simultaneous pass submissions work cleanly for mixed Human + CPU rooms.
