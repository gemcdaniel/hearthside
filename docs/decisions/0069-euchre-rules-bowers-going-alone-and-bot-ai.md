# D69: Euchre Rules, Bowers, Going Alone & 2v2 Bot AI

- **Status:** Confirmed
- **Date:** 2026-12-20
- **Phase:** 21 (Euchre)

## Context

Euchre is the fourth playable card game built on `engine/cards` (D65), `@hearthside/card-table`, and `services/api/internal/cardrooms`. It introduces fixed 2v2 partnerships, a 24-card deck, Right/Left Bower effective-suit rules, two-round trump calling with Stick the Dealer, and Going Alone.

## Decision

- **Players & Partnerships:** Fixed **4 players** in 2v2 teams: **Team 0** (`Seats 0 & 2`) vs. **Team 1** (`Seats 1 & 3`), using `engine/cards.EuchreDeck()` (24 cards: `9` through `A` in all 4 suits).
- **Deal & Kitty:** Deal 5 cards to each player; 4 cards remain in the kitty with the top card (`turnedCard`) flipped face-up. Dealer rotates clockwise each hand.
- **Two-Round Trump Bidding:**
  - **Round 1 (`bid_round_1`):** Starting left of the dealer, each player may `pass` or `order_up { alone }`. If ordered up, the dealer picks up `turnedCard` (6 cards) and enters `dealer_discard` to discard 1 card face-down before trick play begins.
  - **Round 2 (`bid_round_2`):** If all 4 pass in Round 1, `turnedCard` is turned down. Starting left of the dealer, each player may `pass` or `call_trump { suit, alone }` for any suit _other_ than `turnedCard.Suit`.
  - **Stick the Dealer:** Configurable option `stickTheDealer` (default `true`): if the first 3 players pass in Round 2, the dealer must call one of the 3 remaining suits (if `false`, a 4th pass redeals with the next dealer).
- **Effective Suit & Bower Ranking:**
  - **Right Bower:** Jack of the trump suit (highest card).
  - **Left Bower:** Jack of the same-color suit (second-highest card). Its **effective suit is the trump suit**—not its printed suit—for both leading and following suit.
  - Trump order: `Right Bower > Left Bower > A > K > Q > 10 > 9`. Non-trump order: `A > K > Q > J > 10 > 9`.
- **Going Alone:** If the maker chooses `alone: true`, their partner sits out the hand (`sittingOutSeat`) and tricks consist of 3 cards instead of 4.
- **Scoring & Match End:**
  - Makers win 3–4 tricks: `+1` pt.
  - Makers march (win all 5 tricks): `+2` pts (`+4` pts if Going Alone).
  - Defenders euchre the makers (win 3+ tricks): `+2` pts to defenders.
  - First team to `targetScore` (default `10`, optional `5` for quick games) wins.
- **Hidden-Hand & Kitty Secrecy:** `SnapshotForSeat` exposes only `viewerSeat`'s private hand, `legalCards`, `legalCallSuits`, `turnedCard`, `trumpSuit`, `makerSeat`, `goingAlone`, `sittingOutSeat`, `currentTrick`, `lastTrick`, `tricksWon`, `teamScores`, and each opponent's public `handCount`—never other seats' hands or hidden kitty cards.

## Consequences

- `engine/euchre` depends only on `engine/cards` and the Go standard library, compiling cleanly to WebAssembly (`euchre-go.wasm`).
- `services/api/internal/cardrooms` registers the `"euchre"` `CardGameDriver` directly against `engine/euchre`.
