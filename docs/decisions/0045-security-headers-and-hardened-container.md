# D45: Security headers and hardened container defaults

- **Status:** Confirmed
- **Date:** 2026-12-12

## Context

Serving the Go API and PWA from a single container (D25) requires strict browser security headers compatible with Go WebAssembly and Vite's PWA build, plus minimal container privileges in production.

## Decision

Serve strict HTTP security headers directly from `services/api` across API and static PWA responses: `Content-Security-Policy` permitting `'self'` and `'wasm-unsafe-eval'` (required for Standard Go WASM compilation without enabling unsafe JS `eval`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Strict-Transport-Security` (`max-age=31536000; includeSubDomains`) conditionally when `HEARTHSIDE_COOKIE_SECURE=true`. Run the distroless unified container as a dedicated non-root user (`hearthside`, UID/GID `10001`), keeping `/srv/web` and `/server` read-only (`read_only: true`), dropping all Linux capabilities (`cap_drop: [ALL]`), enabling `no-new-privileges:true`, and leaving only `/data` (plus small bounded `/tmp` tmpfs) writable.

## Consequences

- Browser clients get defense-in-depth CSP, framing, MIME, and HSTS guarantees even before external reverse-proxy headers are applied.
- A compromised server process cannot modify `/server`, `/srv/web`, or root system files inside the container.
