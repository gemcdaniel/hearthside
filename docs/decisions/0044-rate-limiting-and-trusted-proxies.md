# D44: In-memory rate limiting and trusted proxy headers

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

When Hearthside runs behind Traefik (D10, D16) or faces the public internet in Phase 7, auth and invite endpoints must resist brute-force attempts without trusting spoofed forwarding headers or adding heavy third-party middleware dependencies.

## Decision

Implement a zero-dependency, memory-bounded token-bucket rate limiter inside `services/api`. Extract client IPs by inspecting `X-Forwarded-For` (rightmost untrusted hop) or `X-Real-IP` **only** when `r.RemoteAddr` falls within `HEARTHSIDE_TRUSTED_PROXIES` (defaulting to private/loopback CIDRs `127.0.0.0/8,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16`). Apply strict limits on auth/invite routes (`10 req/min`, burst `20`), generous limits on standard sync/puzzle/leaderboard routes (`120 req/min`, burst `40`), and exempt `/api/v1/healthz` and static PWA assets. Return `429 Too Many Requests` with `Retry-After` and structured JSON error `{ "error": { "code": "rate_limited", ... } }`.

## Consequences

- Reverse-proxied traffic limits apply per real client IP rather than collapsing onto the Traefik proxy IP, while untrusted direct peers cannot spoof forwarding headers.
- All rate-limiting logic stays self-contained in stdlib Go with zero external Redis or third-party dependencies.
