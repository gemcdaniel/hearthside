# Security & Privacy Policy

## Privacy & Kid-Safe Baseline

Hearthside is designed for family play, including children, under strict privacy guarantees:

- **Zero analytics or tracking:** No third-party analytics SDKs, ad networks, beacons, or external script/font CDNs.
- **Offline-first local storage:** Core gameplay never requires sign-in; profiles, saves, and statistics live locally inside IndexedDB (`hearthside-db`).
- **Private household backend & child protections:** Optional home-server sync is invite-only, enforces child-safe nickname guardrails alongside zero free-text sharing or comments, defaults child `friendsVisible` leaderboard sharing to `false`, strips PII from structured `log/slog` logs, and hardens traffic with per-route rate limiting, a WASM-safe `Content-Security-Policy`, and a non-root read-only container runtime.

## Supported Versions

| Version | Supported | Notes                                                 |
| ------- | --------- | ----------------------------------------------------- |
| `2.1.x` | Yes       | Current PWA + WASM + self-hosted sync & Head-to-Head  |
| `< 2.1` | No        | Superseded pre-release and earlier milestone releases |

## Reporting a Vulnerability

This project is maintained privately for household use. If you discover a security, privacy, offline-storage, or WASM sandbox issue:

1. **Do not** disclose household hostnames, credentials, or reproduction details in public issues or external channels.
2. Report the issue directly to the repository owner via private message or an encrypted private channel with steps to reproduce and affected files.
3. Dependency updates and security patches are verified via GitHub Actions CI (`bun run test`, Go `-race` tests, `golangci-lint`, WASM build, and Playwright checks) prior to release.
