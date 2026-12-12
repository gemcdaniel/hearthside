# D58: Tactile ceramic word board and 100dvh fit

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Wordtiles sits alongside Sudoku under Hearthside's Matte Ceramic & Painted Wood design DNA (D40) and locked `100dvh` zero-scroll gameplay viewport (D41). Multi-board Quordle (4 boards × 9 rows) is notoriously cramped on phones unless designed deliberately.

## Decision

Render Wordtiles with sculpted matte-ceramic letter tiles, a `>= 44×44px` on-screen QWERTY keyboard plus full physical keyboard input, non-color-only state cues (distinct borders/patterns/aria labels alongside green/amber/slate tones), reduced-motion-safe tile flip reveals, and a locked `100dvh` zero-scroll layout using a **2×2 mini-board overview + tap-to-focus quadrant** interaction model for Quordle on narrow viewports.

## Consequences

- Single-board 4/5/6-letter games and 4-board Quordle remain crisp, playable one-handed on mobile portrait, and completely free of viewport scrolling.
- Both Clean Minimal and Warm Hearthside (Light & Dark) token themes preserve WCAG 2.1 AA contrast across tiles, keyboard keys, and status cues.
