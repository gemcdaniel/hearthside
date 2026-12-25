# ADR 0076: Open Family Tables, Card Game Stats & CPU Takeover on Disconnect

- **Date:** 2026-12-25
- **Status:** Accepted
- **Phase:** 28 (v3.0.0 Family Room Polish, Card Stats & Sign-Off)

## Context

Approved family members currently join multiplayer card tables only by typing a 6-character room code, have no lifetime card-game statistics or Family Card Room standings across online and Solo vs. CPU matches, and can stall a 4-player trick-taking table if a seated player disconnects and remains offline.

## Decisions

1. **Open Family Tables (`GET /api/v1/card-rooms/open`):**
   - Returns active, joinable lobby rooms (`status == "lobby"` with at least 1 open CPU/human-replaceable seat), sorted newest first, including `roomCode`, `gameId`, `hostName`, `seatedHumans`, `maxSeats`, `createdAt`, and active `options`.
   - Strictly gated behind approved family authentication (`401` for unauthenticated callers; never exposed to `guest` mode).

2. **SQLite-Backed Card Game Stats (`card_game_stats` & `card_match_dedup`):**
   - Track per-user, per-game lifetime totals (`games_played`, `games_won`, `highlights_json`, `updated_at`) for all 6 card games (`crazyeights`, `gofish`, `hearts`, `euchre`, `spades`, `ginrummy`).
   - Supported highlight counters (bounded `0..1000` per match): `booksCompleted`, `moonShots`, `euchres`, `loneMarches`, `nilsMade`, `gins`, `undercuts`, `multiRoundWins`.
   - Online `cardrooms` matches record automatically server-side upon reaching `finished`.
   - Completed offline Solo vs. CPU matches submit via authenticated `POST /api/v1/card-stats/record`, deduplicated atomically inside a SQLite transaction via `card_match_dedup (match_id PRIMARY KEY)`.
   - `GET /api/v1/leaderboards/cards` returns approved family standings per game or aggregated overall (`gameId=all` or omitted), ranked by `gamesWon DESC`, `winRate DESC`, `gamesPlayed DESC`.

3. **Host CPU Takeover on Disconnect (`POST /api/v1/card-rooms/{code}/seats/{seatIndex}/takeover-cpu`):**
   - Tracks `disconnectedAt` per human seat during active matches.
   - Only the room **Host** may convert a target human seat into a CPU bot, and only when that seat is currently disconnected past the takeover grace window (`60s` default, configurable for tests) or explicitly marked left.
   - Picks an unused character from the 8-character roster at medium difficulty, broadcasts updated seat snapshots + a subtle `system_notice`, and immediately schedules the CPU turn if that seat is active so matches never stall.
