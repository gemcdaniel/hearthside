# D75: Multi-Round Crazy Eights & Per-Game Optional Rules

- **Status:** Accepted
- **Date:** 2026-12-24
- **Phase:** 27

## Context

All 6 card games ship with classic standard rules in `v3.0.0`. Families often play house-rule variations (multi-round Crazy Eights, Jack of Diamonds in Hearts, Farmer's Hand in Euchre, Blind Nil / no bag penalties in Spades, Straight Gin / Oklahoma Gin). Adding these as opt-in engine options keeps every game 100% backward-compatible while expanding replayability.

## Decision

Every optional rule defaults to existing `v3.0.0` behavior (`*bool` for default-`true` flags so omitted JSON fields keep standard defaults):

1. **Crazy Eights (`targetScore`):**
   - `0` (default, single hand) or `100` / `150` / `200` (multi-round match).
   - Hand winner scores sum of all opponents' remaining cards (`8` = 50, `10/J/Q/K` = 10, `A` = 1, `2..9` = face).
   - Transitions `playing` → `hand_summary` → `next_hand` (rotated starter) until `totalScores[winner] >= targetScore`.
2. **Go Fish (`goAgainOnWish`, `emptyHandDrawCount`):**
   - `goAgainOnWish`: default `true`; when `false`, fishing your requested rank still ends your turn.
   - `emptyHandDrawCount`: `1` (default) or `3` for faster kid-friendly refills, capped by remaining pond size.
3. **Hearts (`jackOfDiamonds`, `moonMode`):**
   - `jackOfDiamonds`: default `false`; when `true`, capturing `J♦` awards `-10` pts (Shoot the Moon still triggers on capturing all 13 Hearts + `Q♠`).
   - `moonMode`: `"add_others"` (default, `+26` to opponents) or `"subtract_self"` (`-26` to shooter).
4. **Euchre (`farmersHand`):**
   - `farmersHand`: default `false`; when `true`, a player dealt `>= 3` cards of rank `9`/`10` and zero Aces/face cards may call `call_farmers_hand` for a once-per-hand redeal with the same dealer before bidding.
5. **Spades (`bagPenaltyEnabled`, `blindNilEnabled`):**
   - `bagPenaltyEnabled`: default `true`; when `false`, overtricks still score `+1` each with no `-100` sandbagging penalty.
   - `blindNilEnabled`: default `false`; when `true`, a player whose team trails by `>= 100` pts may bid `blind_nil` (`+200` / `-200`).
6. **Gin Rummy (`variant`):**
   - `"standard"` (default, max knock deadwood `10`).
   - `"straight_gin"` (no knocking; Gin or Big Gin only).
   - `"oklahoma"` (initial upcard sets max knock deadwood: `A` = `0`/Gin only, `2..10` = face value, `J/Q/K` = `10`; Spade upcard doubles hand points).

## Consequences

- Existing saves, default options, bots, and tests remain unchanged.
- All 6 WASM bundles and `cardrooms` drivers expose the new options identically for offline Solo and online rooms.
