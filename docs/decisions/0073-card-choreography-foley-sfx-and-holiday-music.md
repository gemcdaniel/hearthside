# D73: Card Choreography, Tabletop Foley SFX & Ambient/Holiday Music

- **Status:** Accepted
- **Date:** 2026-12-23
- **Phase:** 25

## Context

All 6 card games share `@hearthside/card-table` with compass seating, opponent card fans, and seasonal/holiday themes (D72). To give every card table tactile warmth and readable turn flow without adding heavy binary assets or breaking accessibility, the tabletop needs a shared audio engine and GPU-accelerated card choreography primitives.

## Decision

1. **Zero-Dependency Web Audio Engine (`TableAudioEngine`):**
   - Built strictly on the standard Web Audio API, unlocking cleanly on the first user gesture (`pointerdown` / `keydown`) and running 100% offline with zero network calls.
   - Procedural card foley SFX for 8 cues: `playShuffle`, `playDeal`, `playCardSnap`, `playCardDraw`, `playCardPass`, `playTrickSweep`, `playChime`, and `playTurnPing`.
   - Seamless ambient tabletop music loop with 2 default tracks (`fireside_acoustic`, `evening_lounge`) plus automatic gentle seasonal/holiday melodic motifs when `holidayMusicMode === "auto"` and `resolveActiveHoliday(date)` returns an active holiday window.
   - Smooth gain fades on mute/unmute/track change and automatic pause when `document.visibilityState === "hidden"`.
2. **Independent Controls (D32 LWW Synced):**
   - Uses existing `ProfileSettings` fields (`sfxEnabled`, `sfxVolume`, `musicEnabled`, `musicVolume`) plus `ambientTrack` and `holidayMusicMode` under `gameSettings.cards`.
   - Exposed in **Settings -> Look & Sound** and via a compact quick-audio popover button inside `CardTableShell`.
3. **Reduced-Motion-Safe Card Choreography (`CardFlightLayer`):**
   - Declarative, GPU-accelerated (`transform` / `opacity`) overlay anchored to compass coordinates (`south`, `west`, `north`, `east`, `center`, `stock`, `discard`).
   - Supports `animateShuffle`, `animateDeal`, `animatePlayCard`, `animateDrawCard`, `animatePassCards`, and `animateTrickSweep`, each paired with its foley SFX cue.
   - Strictly bypasses flying motion (instant resolved Promise) when `prefers-reduced-motion: reduce` is active or `animationSpeed === "instant"` (for deterministic Playwright E2E).

## Consequences

- Zero external audio file downloads or asset bloat; all sounds and loops synthesize deterministically offline.
- Every card game can opt into choreography and foley incrementally in Phase 25, Run 2 with no duplicated animation code.
