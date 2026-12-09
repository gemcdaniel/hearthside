# D41: Responsive four-destination navigation shell

- **Status:** Confirmed
- **Date:** 2026-12-08

## Context

Consolidating profiles, households, stats, settings, and leaderboards into header triggers and large modal dialogs made everyday actions (switching players, browsing leaderboards, checking daily progress) feel cluttered and heavy.

## Decision

Structure the Hearthside shell around four top-level destinations: **Play**, **Leaderboards**, **Family**, and **Settings**. Render primary navigation as a fixed Bottom Tab Bar (`< 768px`, with `env(safe-area-inset-bottom)` padding and `>= 48px` touch targets) and as a Slim Left Navigation Rail (`>= 768px`, with active profile shortcut). Completely hide shell primary navigation whenever an active game launches so the `100dvh` zero-scroll puzzle board retains 100% of its viewport geometry.

## Consequences

- Family members reach any game, leaderboard, profile switcher, or setting in one tap on phone, tablet, or desktop.
- Active gameplay keeps complete visual focus with zero chrome distraction.
