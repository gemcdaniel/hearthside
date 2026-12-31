# Hearthside

**Hearthside** is a free, offline-first, kid-safe family game app starting with **Sudoku**, built to run crisply across Windows 10/11, Linux, Android phones and tablets, and evergreen desktop/mobile browsers as an installable Progressive Web App (PWA) with an optional self-hosted Go + SQLite home server.

---

## Highlights

- **100% Offline-First PWA & Self-Hosted Sync:** Self-hosted variable fonts, bundled WebP artwork, vector boards, precached JS/CSS chunks, IndexedDB storage (`hearthside-db`), JSON save export/import, and a client-side Go WebAssembly engine with zero external CDN requests or analytics. Sign in to an optional self-hosted household server via invite-only **Email + Argon2id** or **OIDC** (Discovery + PKCE) for non-destructive profile linking, optimistic revision-tracked cloud save sync with conflict resolution, and append-only puzzle record stats & streak merging.
- **Responsive 4-Destination Shell & Family Profiles:** Bottom Tab Bar (`< 768px`) and Left Navigation Rail (`>= 768px`) spanning **Play**, **Leaderboards**, **Family**, and segmented **Settings**, hiding automatically during active `100dvh` gameplay. Features a guided first-run Welcome onboarding flow, _"Who's Playing?"_ quick switching across local and linked household/child profiles, custom nicknames with kid-safe validation + Preset Nickname Picker, and 10 sculpted Matte Ceramic & Painted Wood character avatars.
- **Dual Themes & Accessible Craft:** **Clean Minimal** and **Warm Hearthside** in **Light** and **Dark** modes with live theme previews, dynamic `<meta name="theme-color">` sync, a locked `100dvh` zero-scroll gameplay viewport, Pointer Events (touch, mouse, and S Pen/stylus), reduced-motion-safe micro-interactions, stacked focus traps, full keyboard navigation, and WCAG 2.1 AA `@axe-core/playwright` audits across every screen and theme variant.
- **Pure-Go Sudoku Engine (WASM & Server Parity):** Allocation-free MRV uniqueness solver (`CountSolutions`), mixed 180° rotational and asymmetric (`SymmetryMixed`) puzzle generation, tuned Easy/Medium/Hard logical solver & grader, 150-puzzle starter bank + deterministic overflow + server-replenished pool, and deterministic date-seeded Daily Puzzles with Go/WASM parity.
- **Thoughtful Solo & Head-to-Head Sudoku Gameplay:** Layered `manualNotes` and editable `Auto-Show` candidate overlay (preserving manual notes in memory), softer toggleable matching-note highlights, split duplicate-conflict vs. kid-friendly wrong-value toggles, on-demand **Check Board**, unlimited undo/redo, 4-tier progressive WASM hints, procedural Web Audio SFX + ambient music (with audio mute/volume kept device-local), plus **Real-Time Head-to-Head Races** (2–4 players over WebSockets with private 6-character room codes, `/?room=<CODE>` deep links, spoiler-free progress bars, authoritative finish podium with Rematch, and 60s disconnect/wake resiliency).
- **Leaderboards, Child Safety & Hardened Ops:** Server-validated Daily and Per-Puzzle leaderboards ranked by solve time and hints used (**Household** vs. **Friends** scopes, **No-Hint Only** filter, **Today's Family Daily** summary, and child `friendsVisible` defaulting OFF) with zero free-text sharing, tiered in-memory rate limiting, WASM-safe CSP & security headers, read-only non-root container defaults, WAL-safe `-backup` (`VACUUM INTO`) snapshots, and PII-free structured logging.

---

## Repository Structure

| Path                  | Purpose                                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `apps/web/`           | Installable React + Vite PWA shell, IndexedDB persistence & sync engine, WebSocket room client, Web Audio, E2E specs  |
| `packages/game-core/` | Framework-agnostic plugin contract, sync/room types, audio & storage abstractions, nickname validator                 |
| `packages/ui/`        | Semantic `--hs-*` CSS design tokens (`Clean Minimal` / `Warm Hearthside`), `ThemeSwitcher`, `useFocusTrap`            |
| `games/sudoku/`       | Sudoku plugin: pure deterministic reducer, event log, D8/D12/D20/D21 logic, starter bank, WASM worker & UI            |
| `engine/sudoku/`      | Pure-Go Sudoku solver, grader, rotational & asymmetric generator (`SymmetryMixed`), `genbank` CLI, Go WASM entrypoint |
| `services/api/`       | Pure-Go HTTP + WebSocket API & SQLite (`CGO_ENABLED=0`) backend serving auth, sync, puzzles, leaderboards, rooms, PWA |
| `assets/`             | Matte Ceramic & Painted Wood artwork, sculpted avatars, and asset provenance manifest (`assets/manifest.json`)        |
| `deploy/`             | Multi-stage hardened non-root `Dockerfile`, `docker-compose.yml`, and `.env.example`                                  |
| `scripts/`            | WASM builder (`build-wasm.sh`) and WAL-safe retention backup script (`backup-hearthside.sh`)                          |
| `docs/`               | Architecture plan (`docs/plan.md`), design DNA (`docs/design/DESIGN.md`), ADRs (`docs/decisions/`), ops runbooks      |

---

## Quick Start

### Prerequisites

- **Bun** `1.4.5+`
- **Go** `1.27.4+` (for engine/API tests, rebuilding WebAssembly artifacts, and running the backend)
- Optional (for linting Go modules): `golangci-lint`

### Local Development

```bash
# 1. Install JavaScript/TypeScript workspace dependencies
bun install

# 2. Build the Standard Go WASM binary + manifest into apps/web/public/wasm/
bun run build:wasm

# 3. Start the Vite development server (offline-capable standalone shell)
bun run --cwd apps/web dev

# 4. Optional: start the Go API + SQLite server in another terminal (proxied via Vite /api)
HEARTHSIDE_COOKIE_SECURE=false go run ./services/api/cmd/server
```

On WSL2 Windows setups, keep the repository inside the Linux filesystem (for example `~/projects/hearthside`), not under `/mnt/c`.

---

## Verification

Run the Web & Go verification suites locally before committing changes:

```bash
# Web / TypeScript / PWA
bun run typecheck
bun run lint
bun run format:check
bun run test
bun run build
bun run test:e2e

# Go modules & WASM build
go vet ./engine/sudoku/... ./services/api/...
go test -race ./engine/sudoku/... ./services/api/...
(cd engine/sudoku && golangci-lint run --config ../../.golangci.yml && GOOS=js GOARCH=wasm go build ./...)
(cd services/api && golangci-lint run --config ../../.golangci.yml)
```

---

## Deployment

Self-hosted container configuration lives in [`deploy/`](deploy/):

- [`deploy/Dockerfile`](deploy/Dockerfile) builds Go WASM assets, the Vite PWA (`dist/` + pre-compressed `.gz`), and the `CGO_ENABLED=0` `services/api` binary into a read-only, non-root `distroless` image (`USER hearthside:hearthside`).
- [`.github/workflows/release-containers.yml`](.github/workflows/release-containers.yml) publishes versioned `linux/amd64` release images to `ghcr.io/gemcdaniel/hearthside` on `v*.*.*` tags.
- [`deploy/docker-compose.prod.yml`](deploy/docker-compose.prod.yml) deploys pre-built GHCR images (`HEARTHSIDE_VERSION=v3.3.0`), while [`deploy/docker-compose.yml`](deploy/docker-compose.yml) builds locally from source. See [`docs/deployment.md`](docs/deployment.md), [`deploy/.env.example`](deploy/.env.example), and [`docs/ops/backup-and-restore.md`](docs/ops/backup-and-restore.md).

---

## Documentation

- [Project Plan (`docs/plan.md`)](docs/plan.md)
- [Design DNA (`docs/design/DESIGN.md`)](docs/design/DESIGN.md)
- [Architecture Decision Records (`docs/decisions/`)](docs/decisions/README.md)
- [Backup, Restore & Rollback Runbook (`docs/ops/backup-and-restore.md`)](docs/ops/backup-and-restore.md)
- [Changelog (`CHANGELOG.md`)](CHANGELOG.md)
- [Security & Privacy Policy (`SECURITY.md`)](SECURITY.md)
- [License (`LICENSE`)](LICENSE)
