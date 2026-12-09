# D42: Segmented Settings cards with live theme previews

- **Status:** Confirmed
- **Date:** 2026-12-08

## Context

Combining account setup, profile management, appearance controls, audio sliders, Sudoku toggles, JSON backups, and developer diagnostics into one tall scrollable modal slowed routine preference changes.

## Decision

Organize **Settings** into four calm, scannable cards with generous vertical breathing room: **Look & Sound** (visual theme preview cards showing live token swatches + Light/Dark toggle + SFX/Music controls), **Gameplay** (Sudoku assist toggles), **Account & Sync** (household sign-in, sync status, Sync Now, conflict resolution), and a collapsed-by-default **Data & Diagnostics** accordion (storage persistence, JSON import/export, developer diagnostics, and app/engine version metadata).

## Consequences

- Common settings changes take seconds without scrolling past developer diagnostics or JSON backup controls.
- Visual theme preview cards demonstrate Clean Minimal and Warm Hearthside palettes accurately in both Light and Dark modes using CSS custom properties.
