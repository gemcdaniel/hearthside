# D47: Family-scale load test and PII-free log audit

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Because Hearthside enforces `SetMaxOpenConns(1)` on SQLite (D26) and guarantees zero PII/analytics in logs, both concurrency headroom and log redaction must be continuously verified by automated tests rather than manual inspection alone.

## Decision

Maintain automated Go `-race` checks covering: (1) a concurrent family-scale load test simulating 20 simultaneous household/friend clients with zero `SQLITE_BUSY` errors and sub-100ms p95 request latency, and (2) a `log/slog` PII-leakage audit capturing `slog.LevelDebug` JSON logs across bootstrap, login, failed login, invite creation, and leaderboard submissions with distinctive canary values to guarantee zero PII, credentials, or session secrets appear in logs.

## Consequences

- Regressions in SQLite lock contention or accidental PII logging fail CI immediately.
