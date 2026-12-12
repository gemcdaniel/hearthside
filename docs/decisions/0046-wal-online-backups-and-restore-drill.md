# D46: WAL-safe online backups and tested restore drill

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

SQLite runs in WAL mode (`hearthside.db` + `-wal`/`-shm`), so naive file copies while the server is running risk torn snapshots or missed WAL frames.

## Decision

Add a `-backup <path>` CLI mode to `/server` executing SQLite `VACUUM INTO` for atomic, zero-downtime consistent snapshots from WAL-mode databases, paired with a retention script (7 daily, 4 weekly) and a tested backup/restore/rollback runbook in `docs/ops/`.

## Consequences

- Household accounts, saves, puzzle records, and leaderboards can be backed up cleanly on a schedule without stopping the Hearthside container.
- Restore and rollback procedures remain repeatable and verified prior to release 2.0.
