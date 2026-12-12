# D52: Reconnect resiliency grace window

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Mobile browsers and tablets frequently drop WebSockets briefly when switching apps, waking from sleep, or moving between Wi-Fi access points. Immediately ejecting disconnected racers would ruin family matches.

## Decision

Active rooms live in memory inside `services/api` with a **60-second disconnect grace window**. Dropping a WebSocket during `countdown` or `playing` marks the player disconnected and starts a 60-second timer; reconnecting within the window cancels the timer, restores the player's seat, and pushes the full current room and puzzle snapshot. Expired players are marked forfeited and idle/empty rooms are evicted automatically.

## Consequences

- Transient Wi-Fi or tab-switch drops recover seamlessly without database writes or persisting ephemeral rooms in SQLite.
- Server memory stays bounded via automatic grace timers and idle/empty room eviction.
