# D74: Character Voices, Talking Animations, Adult Banter & Banter-Synced Pacing

- **Status:** Accepted
- **Date:** 2026-12-24
- **Phase:** 26

## Context

With compass seating, opponent fans, tabletop/holiday themes (D72), and card choreography/foley audio (D73) in place, the 8-character CPU cast can feel truly alive with expressive talking animations, optional voiced banter clips, readable captions, a PG-13 Adult Banter tier strictly gated away from children, and pacing that never interrupts an active quip.

## Decision

1. **Stable Line IDs & Audio Lookup:**
   - Every banter line in `engine/cards` carries a deterministic `lineId` (e.g., `zorp_big_play_01`, `nana_ruth_adult_win_round_01`), `tier` (`"family"` | `"adult"`), and word-count-estimated `durationMs` (clamped `1400–4200ms`).
   - Frontend resolves `/assets/audio/voices/{characterId}/{lineId}.ogg` (with `.mp3` fallback), gracefully falling back to a subtle character-pitched Web Audio chime + `durationMs` timer when uncached/offline or muted.
2. **Adult Banter Child-Safety Gate (Hard Invariant):**
   - PG-13 / witty sarcastic `tier: "adult"` lines exist for all 8 characters alongside the default `tier: "family"` pool.
   - **Never** displayed in Settings for `isChild: true` accounts or in **Just Play (`guest`)** mode.
   - **Server-enforced:** in `services/api/internal/cardrooms`, if _any_ seated human has `isChild == true`, `adultBanter` is automatically forced `false` regardless of host preference.
3. **Banter-Synced CPU Pacing:**
   - Per-profile D32 LWW preferences: `cpuSpeed` (`slow` | `normal` | `fast`, default `normal`), `tieSpeedToBanter` (default `true`), `voiceEnabled` (default `true`), `voiceVolume` (`0..100`, default `85`), `captionsEnabled` (default `true`), and `adultBanter` (default `false`).
   - When `tieSpeedToBanter` is enabled, the next CPU turn waits for the active voice clip / caption reading duration before firing so bubbles never overlap.

## Consequences

- Family-safe defaults remain untouched for kids and guests.
- Voice clips can be dropped into `assets/audio/voices/{characterId}/{lineId}.ogg` without code changes.
