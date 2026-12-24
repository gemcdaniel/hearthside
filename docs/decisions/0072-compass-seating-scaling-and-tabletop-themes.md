# D72: Compass Seating, Opponent Card Fans, Device Scaling & Card/Table/Holiday Themes

- **Status:** Accepted
- **Date:** 2026-12-23
- **Phase:** 24

## Context

With all 6 card games (Crazy Eights, Go Fish, Hearts, Euchre, Spades, Gin Rummy) running on `@hearthside/card-table`, the shared tabletop layout still stacks opponents in a top strip without face-down opponent card fans, lacks device-tier sizing tokens, and uses a single felt palette and card-back pattern. Additionally, the shell chrome benefits from a warm, handcrafted polish pass away from flat generic surfaces.

## Decision

1. **Compass Seating:**
   - **2-player tables (1 opponent):** Opponent sits at **North**.
   - **3-player tables (2 opponents):** Opponents sit at **West** and **East**.
   - **4-player tables (3 opponents):** Opponents sit at **West**, **North**, and **East**.
   - Local player is always anchored at **South**.
2. **Opponent Card Fans:**
   - Each opponent seat displays a compact overlapping face-down `OpponentCardFan` oriented toward the center felt (horizontal for North, compact angled side fan for West/East), reflecting only public `handCount` (capped at 7 visual mini-cards + `tabular-nums` count badge). Strictly never receives or renders private card faces.
3. **Device-Aware Scaling:**
   - Responsive CSS custom properties (`--hs-ct-card-w`, `--hs-ct-card-h`, `--hs-ct-portrait-size`, `--hs-ct-fan-overlap`) tuned across:
     - Phone portrait (`< 640px`)
     - Tablet (`640px–1023px`)
     - Desktop (`>= 1024px`)
   - Preserves strict `100dvh` zero-scroll fit on every breakpoint.
4. **Card, Table & Seasonal/Holiday Themes (D32 LWW synced under `gameSettings.cards`):**
   - `tableTheme`: `classic_felt` (default) | `navy_linen` | `warm_terracotta` | `cabin_wood`
   - `cardBack`: `botanical` (default) | `geometric_quilt` | `midnight_star` | `holiday_seasonal`
   - `cardFaceStyle`: `classic` (default, warm ivory) | `crisp` (high-contrast bright white/charcoal)
   - `holidayThemeMode`: `auto` (default) | `off` | explicit holiday override (`winter_holidays`, `new_year`, `valentines`, `spring`, `summer_fourth`, `halloween`, `autumn`)
   - All palettes adapt to Light and Dark modes while maintaining WCAG 2.1 AA contrast.

## Consequences

- Every card game inherits compass seating, opponent card fans, responsive scaling, tactile felt/linen surfaces, and seasonal/holiday accents automatically through `CardTableShell`, `CardBack`, and `PlayingCard`.
- Holiday detection is a pure deterministic helper (`resolveActiveHoliday`) requiring zero network calls and zero external assets.
