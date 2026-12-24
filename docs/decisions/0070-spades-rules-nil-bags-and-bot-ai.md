# D70: Spades Rules, Nil Bidding, Bags & 2v2 Bot AI

- **Status:** Confirmed
- **Date:** 2026-12-23
- **Phase:** 22 (Spades)

## Context

Spades is the fifth playable card game built on `engine/cards` (D65), `@hearthside/card-table`, and `services/api/internal/cardrooms`. It introduces fixed 2v2 partnership trick bidding (including Nil), always-trump Spades with a breaking-Spades lead restriction, and cumulative bags with sandbagging penalties.

## Decision

- **Players & Deal:** Fixed **4 players** in 2v2 teams: **Team 0** (`Seats 0 & 2`) vs. **Team 1** (`Seats 1 & 3`), using `engine/cards.StandardDeck()` (13 cards each). Dealer rotates clockwise each hand.
- **Bidding (`bidding`):** Starting left of the dealer, each player bids `0` (**Nil**) through `13` tricks. A team's combined contract is the sum of non-Nil bids on that team.
- **Trick Play (`playing`):**
  - Player left of the dealer leads Trick 1.
  - Players must follow the lead suit if able.
  - Spades are always trump (`A♠ > K♠ > ... > 2♠`), and cannot be led until **Spades are broken** (a Spade has been played on an earlier trick) or the leader holds only Spades.
  - Highest Spade wins if any Spade is played; otherwise highest card of the lead suit wins and leads next.
- **Scoring, Nil & Bags:**
  - **Nil Bonus/Penalty:** A player bidding `0` (`Nil`) who takes `0` tricks earns `+100` pts for their team; taking `1+` tricks incurs `-100` pts (failed Nil tricks count toward team bags, not toward the partner's non-Nil bid).
  - **Team Contract:** If a team's non-Nil bidder(s) take at least their combined bid `B`, they score `B * 10` plus `+1` pt per overtrick (**bag**). If they fall short, they are **set** and score `-(B * 10)` (no bags added).
  - **Sandbagging Penalty:** Every time a team's cumulative `bags` reaches `10`, deduct `100` pts and subtract `10` from `bags` (handling multiple rollovers cleanly).
- **Match End:** Match ends after any hand where at least one team reaches or exceeds `targetScore` (default `500`, optional `250` for quick games) and scores are not tied; highest team score wins.
- **Hidden-Hand Secrecy:** `SnapshotForSeat` exposes only `viewerSeat`'s private hand, `legalCards`, `bids`, `currentTrick`, `lastTrick`, `spadesBroken`, `tricksWon`, `teamScores`, `teamBags`, `lastHandBreakdown`, and each opponent's public `handCount`—never other seats' hands.

## Consequences

- `engine/spades` depends only on `engine/cards` and the Go standard library, compiling cleanly to WebAssembly (`spades-go.wasm`).
- `services/api/internal/cardrooms` registers the `"spades"` `CardGameDriver` directly against `engine/spades`.
