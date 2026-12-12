# D49: Private room codes and match rules

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Family members and invited friends need a quick way to gather into a live race on phones, tablets, and desktops without public matchmaking or exposing the server to unauthenticated traffic.

## Decision

Any authenticated household profile can host a room specifying `difficulty` (`easy`, `medium`, or `hard`) and `hintsAllowed` (default `false`). Rooms are addressed by short 6-character unambiguous uppercase codes generated from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (excluding `0`, `O`, `1`, `I`, and `L`) and are strictly restricted to authenticated households on the private server.

## Consequences

- Room codes are easy to read aloud across a living room or type on mobile keyboards without lookalike character typos.
- No unauthenticated guests can inspect or join live rooms.
