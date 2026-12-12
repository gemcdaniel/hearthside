# D51: Authoritative server finish and podium

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Client clocks can drift across Windows laptops and Android tablets, and clients cannot be trusted to self-report victory or elapsed solve times cleanly.

## Decision

The Go server generates and retains the canonical puzzle and `solution`, broadcasts a synchronized server UTC `startAt` timestamp after a 3-second countdown, validates submitted 81-character `solutionGrid` values cell-for-cell against the canonical solution, and locks official finish `rank`, `elapsedMs` (relative to `startAt`), and `finishedAt`.

## Consequences

- Invalid or tampered submissions receive an error event without advancing rank or ending the race.
- Official podium order and finish times remain consistent across all connected devices.
