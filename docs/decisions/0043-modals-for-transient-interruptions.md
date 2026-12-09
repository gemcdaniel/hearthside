# D43: Reserve modal dialogs strictly for transient interruptions

- **Status:** Confirmed
- **Date:** 2026-12-08

## Context

Full-screen features rendered inside centered dialog overlays feel cramped on narrow mobile screens and require nested modal stacking (e.g., jumping from Library -> Leaderboard modal, or Settings -> Sync Conflict modal).

## Decision

Reserve modal dialogs strictly for transient gameplay or conflict interruptions: `SyncConflictModal`, Victory modal, Pause curtain, New Puzzle confirmation, and in-game Statistics. Primary views (**Play**, **Leaderboards**, **Family**, **Settings**) are full top-level destinations within the responsive shell.

## Consequences

- Deep screens such as Family and Leaderboards gain full vertical and horizontal space across mobile, tablet, and desktop layouts.
- Focus trapping and Escape dismissal stay predictable without stacked full-page modals.
