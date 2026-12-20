# D65: Shared Card Engine, 8-Character CPU Cast & Hidden-Hand Secrecy

- **Status:** Confirmed
- **Date:** 2026-12-20
- **Phase:** Phase 17 (Card Table & CPU Cast Foundation, `v3.0.0`)

## Context

`v3.0.0` introduces six classic family card games (Crazy Eights, Go Fish, Hearts, Euchre, Spades, and Gin Rummy) that must share a single tactile card table, work 100% offline against friendly CPU opponents, and support authoritative multiplayer rooms where players cannot peek at opponents' hidden hands.

## Decision

1. **Shared pure-Go core (`engine/cards`):** One standalone pure-Go module (`CGO_ENABLED=0`, standard library only, zero external runtime dependencies) provides standard 52-card and Euchre 24-card decks, deterministic SplitMix64 PRNG shuffling, seat/turn management (including clockwise/counter-clockwise, skip, reverse, and 2v2 partner pairing), and a reusable bot/banter framework consumed by all six `v3.0.0` card games.
2. **8-character CPU cast:**
   - `zorp` (Alien — Analytical)
   - `pip` (Axolotl — Wildcard)
   - `aurelia` (Unicorn — Aggressive)
   - `barnaby` (Bear — Defensive)
   - `nana_ruth` (Human — Card Shark)
   - `leo` (Human — Tempo)
   - `captain_sal` (Human — Gambler)
   - `maya` (Human — Adaptive)
3. **Personality × Difficulty independence:** Normalized character traits (`Aggression`, `RiskTolerance`, `DefensiveBias`, `WildcardBias`, `TempoBias`, each `0.0..1.0`) are independent of **Difficulty** (`easy` | `medium` | `hard`), which scales `MemoryAccuracy`, `NoiseRate`, and `LookaheadDepth` so children can play any favorite character on Easy.
4. **Reactive expressions & family-friendly banter:** Each CPU exposes 5 expressions (`idle`, `thinking`, `happy`, `shocked`, `celebrating`) and event-driven quips across 8 card-table events (`EventGameStart`, `EventBigPlay`, `EventGotBlocked`, `EventBadDraw`, `EventWinTrick`, `EventWinRound`, `EventLoseRound`, `EventHumanHesitating`). A deterministic `BanterEngine` enforces per-seat cooldowns and a global 1-speaker-per-turn-beat cap.
5. **Hidden-hand secrecy:** `Seat.Hand` carries `json:"-"` so default serialization never leaks hidden cards. Explicit `PublicSeatView` / `PrivateSeatView` redaction helpers guarantee multiplayer rooms in `services/api` send each human only their own hand plus public table state and opponent card counts. Solo play vs. CPU runs 100% offline in WebAssembly (`cards-go.wasm`).

## Consequences

- All six card games share byte-for-byte identical deck, shuffle, turn-order, redaction, and banter behavior across Go API and WASM.
- Adding a new card game requires only game-specific rules and AI heuristics layered on top of `engine/cards`.
- Zero risk of accidental hidden-hand leakage through default struct JSON marshaling.
