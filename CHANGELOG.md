# Changelog

All notable changes to Hearthside are documented in this file.

## [3.3.3] - 2026-12-31

Patch release fixing Yacht Dice scorecard clipping, improving mobile card cascade legibility and rail spacing in FreeCell and Klondike Solitaire, and polishing Rummy 500 and Gin Rummy gameplay flow and mobile multi-select ergonomics.

### Yacht Dice

- **Scorecard Stability & Full Visibility:** Eliminated intermittent vertical layout shifts and scorecard clipping so **Chance** and **Grand Total** remain visible and reachable across desktop, tablet, mobile, and zoomed viewports (condensed upper summary band, scrollable body with focusable cue, and 2-column desktop layout for 1–2 players).

### FreeCell & Klondike Solitaire Mobile Card Faces

- **Top-Bar Cascade Indices:** Added a horizontal `top-bar` card-face index layout (Rank top-left, Suit top-right) across all 6 card decks so buried cascade suits stay fully legible on mobile.
- **4-Color Deck Toggle:** Added an optional **4-Color Deck** preference (Blue Diamonds, Green Clubs; WCAG AA+) in Settings → Card Decks & Tabletop plus quick 1-tap header toggles in FreeCell and Klondike Solitaire.
- **FreeCell Mobile Rail Clearance:** Slimmed the mobile wooden rail and switched mobile card sizing to container-relative `100cqw` units with generous felt padding so Free Cells, Foundations, and outer tableau columns clear the viewport edges cleanly.

### Rummy 500 & Gin Rummy Flow

- **Hand Progression & Action Ergonomics:** Added a viewport-centered **Hand Complete** modal with a prominent **`Deal Hand 2`** (`Deal Hand N`) CTA (and sticky actions in Gin Rummy), step-by-step turn-phase prompts, readable fanned discard pile pickup/confirm/toast handling, one-tap **Sort (Rank / Suit)** toggle, auto-detected **`Meld (+X pts)`**, highlighted legal **`Lay Off`** targets, contextual **`Discard`** button, and one-tap **`Clear`**.
- **Mobile Melds & Multi-Select Tray:** Made table melds flexibly scrollable and keyboard-focusable with higher-contrast owner labels and an unclipped 2-line status banner; introduced a flat, horizontal-swipe multi-select hand tray with monotonic z-index, bottom-left `✓` selection badge, and suppressed sticky-hover lifting so adjacent cards stay easy to tap and never shift when deselected.

## [3.3.2] - 2026-12-31

Patch release adding a zero-restart, SQLite-backed invite-only allowlist for Google Sign-In while keeping offline Guest play open.

### Invite-Only Google Sign-In & Admin UI

- **Zero-Restart Invite-Only Google Sign-In:** Added SQLite-backed `invited_emails` allowlist (`0019_invited_emails.sql`) gated by `HEARTHSIDE_AUTH_INVITE_ONLY` (default `false`) and unified bootstrap admins `HEARTHSIDE_ADMIN_EMAILS` (merged with legacy `HEARTHSIDE_ADMIN_EMAIL`). Guest offline play always remains open; uninvited OAuth logins redirect to `/?auth_error=invite_only` with a friendly dismissible notice banner and zero account or session rows created.
- **Admin Invite Management API & UI:** Added server-enforced `/api/admin/invites` (`GET`/`POST`/`DELETE`) with immediate session revocation on invite removal (preserving saved game history) and **Settings → Profile & Account → Invite Access Control** (`AdminInviteCard`, visible only to bootstrap admins).

## [3.3.1] - 2026-12-31

Patch release adding an open-source, runtime-configurable public Privacy Policy page at `/privacy` for Google OAuth verification.

### Privacy & Open-Source Configuration

- **Public Privacy Policy (`/privacy`):** Added a public, login-free Privacy Policy route and crawler-safe static HTML/CSS fallback (`apps/web/public/privacy/index.html`, `services/api/internal/httpapi/static.go`, `apps/web/src/components/PrivacyView.tsx`) compliant with Google OAuth verification (CSP-clean external stylesheet, zero login wall, Workbox `navigateFallbackDenylist`, and footer/sign-in links on Welcome, Play, and Settings).
- **Open-Source Runtime Configuration:** Made the displayed public site URL and privacy contact email runtime-configurable via `HEARTHSIDE_PUBLIC_BASE_URL` and `HEARTHSIDE_PRIVACY_CONTACT_EMAIL` (exposed via `/api/v1/auth/providers` and injected server-side on `/privacy` with HTML/URL escaping and generic fallbacks when unset; documented in `deploy/docker-compose.prod.yml` and `deploy/.env.example`).

## [3.3.0] - 2026-12-31

Hearthside v3.3.0 brings **5 new games**, global **Pass & Play (Same Device)** support, a comprehensive commercial UI/UX polish wave, restored and expanded **Chirp 3: HD voiced banter** across every game domain, and an automated **GHCR container release pipeline**.

### New Games

- **Yacht Dice (`engine/dice/yacht`, `games/yacht`):** 1–4 player dice classic with an authentic ruled cream paper scorepad (Upper Section with SVG die-face pips `1`–`6`, `TOTAL SCORE`, `BONUS ≥ 63 → +35`, Lower Section with `HOW TO SCORE` cues, `Yacht Bonus` checkmarks, `GRAND TOTAL`, pencil previews, and red-ink zero scratches).
- **Farkle (`engine/dice/farkle`, `games/farkle`):** 2–4 player push-your-luck dice game on a parlor rolling mat with Hot Dice resets, opening threshold & target-score house rules, and Final Round tie resolution.
- **Dominoes (`engine/board/dominoes`, `games/dominoes`):** 2–4 player Double-6 dominoes with Draw / Block / All Fives modes, walnut tile rack, continuous 90° winding snake chain, perpendicular double pip counting, and Resume restore.
- **FreeCell Solitaire (`engine/cards/freecell`, `games/freecell`):** Full-bleed card table sanctuary with exact supermove calculation, unlimited Undo, smart hints, and deterministic **Daily FreeCell Deal** leaderboards.
- **Wonder Trail (`engine/board/trail`, `games/wondertrail`):** 2–4 player illustrated storybook trail game with 3 full-bleed painted boards (**Candy Kingdom**, **Enchanted Woodland**, **Starlight Spaceway**), 12 sculpted heirloom SVG pawns, tactile **Choose Your Piece** picker across Solo / Pass & Play / Online lobbies, and per-profile slot persistence.

### Global Pass & Play

- Offline Same-Device **Pass & Play** added across all board games (**Connect Four**, **Checkers**, **Reversi**, **Mancala**, **Backgammon**, **Chess**), **Wonder Trail**, **Yacht Dice**, **Farkle**, and **Dominoes** (with privacy curtains for hidden-hand games).

### Commercial UI/UX Polish

- **Unified Design System:** Canonical button/pill/card radii, size scales, elevation tokens, semantic `--hs-warning`/`--hs-danger`/`--hs-success` and Connect Four Red/Gold disc tokens across light and dark modes.
- **Zero Clipping & Ergonomics:** Eliminated viewport overflow across desktop (`1280×800`) and mobile (`390×844`), unlocked overflowing turn indicators, standardized `≥44×44px` mobile touch targets, fixed instant **Resume** sync on exit, persisted the **Play** category filter on return, and defaulted all CPU setup slots to **Random**.
- **Reliability Fixes:** Resolved `useEffect` CPU deadlocks in Farkle, Yacht Dice, and Wonder Trail; prevented null JSON slice serialization across Go engines (`trail`, `yacht`, `farkle`, `dominoes`); tightened sticky-space bounds guards.

### Voiced Character Banter

- **Restored Audio & Full Playback:** Fixed silent non-card banter audio, added 8-character procedural voice cues as graceful offline fallback, prevented `BanterBubble` auto-dismiss timers from cutting off active `.ogg` clips mid-sentence, and added `Voices`/`Captions` quick toggles to table audio popovers.
- **Portrait-Anchored Speech Bubbles:** Introduced reusable viewport-clamped `SeatAnchoredBanter` pointing directly at the speaking CPU portrait across Card, Board, Dice, and Trail games.
- **Expanded TTS Catalog (888 Clips):** Preserved all 288 original lines and added 600 TTS-friendly, domain-tagged (`trail`, `dice`, `board`) lines mirrored 1-to-1 across `engine/cards`, `assets/audio/voices/manifest.json`, and `packages/card-table/src/offlineBanterData.ts` (with provenance registered in `assets/manifest.json` and zero card jargon outside card games). Updated **Nana Ruth** to the warmer mature Google Cloud `en-US-Chirp3-HD-Gacrux` voice (`speakingRate: 0.91`).

### Container Release Pipeline

- Added `.github/workflows/release-containers.yml` (least-privilege GHCR builds on `v*.*.*` tags and `workflow_dispatch`), BuildKit-cached `deploy/Dockerfile` (including `assets/boards` & `assets/audio`), `deploy/docker-compose.prod.yml` pull-based deployment, and `docs/deployment.md`.

## [3.2.0] - 2026-12-28

Hearthside v3.2.0 — Parlor Classics & Solo Sanctuary adds **Mancala (Kalah)**, **Backgammon**, **Chess**, and **Klondike Solitaire** with **Daily Solitaire Deal** leaderboards, selectable **Board Surface Themes**, zero-layout-shift tabletop stability, and pre-release security & game-logic audit hardening.

### Parlor Board Classics (`engine/board`, `packages/board-table`)

- **Mancala (Kalah):** Carved wooden board overlaid on themed tabletops, deterministic overlapping translucent jewel-tone glass gems, sequential sowing, extra turns, opposite-pit captures, 3 CPU difficulty tiers, and Online Family Tables.
- **Backgammon:** Brass-hinged inlaid parlor case with reusable `DiceTray` primitive and procedural dice foley, server-authoritative multiplayer dice, doubles, bar re-entry, bearing off, optional Doubling Cube, and Gammon/Backgammon scoring.
- **Chess:** Full standard rules (castling, en passant, pawn promotion, checkmate/stalemate, insufficient material, threefold repetition, 50-move rule), high-contrast Staunton SVG pieces, 3 CPU difficulty tiers (with stabilized Black/White CPU turn loop), and Online Family Tables.

### Solo Card Sanctuary (`engine/cards/solitaire`, `games/solitaire`)

- **Klondike Solitaire & Daily Deal:** Full-bleed card table overlay supporting all 6 SVG decks, Draw 1 / Draw 3, Standard / Vegas scoring, unlimited Undo, smart Hint, Auto-Complete cascade, offline-first resume/sync, and deterministic date-seeded **Daily Solitaire** leaderboards.

### Themes, Polish & Security

- **Board Surface Themes:** Added Settings picker for `Classic Walnut`, `Warm Birch`, and `Green Parlor Felt` across all 6 board games with WCAG AA contrast.
- **Tabletop Stability & Art:** Zero-layout-shift tabletop layout across Mancala, Backgammon, Chess, and Solitaire, plus frameless 4:3 cover art for all 4 new games.
- **Pre-Release Audit Hardening:** Online Chess CPU/draw-offer scheduling via `BotSeatGameState`, Backgammon multi-point `next_game` off-turn support, `SyncSeat` takeover sync across Chess/Backgammon/Mancala, cross-user Solitaire `matchId` dedup scoping & monotonic Daily streak ordering, and strict WASM bounds validation.

## [3.1.0] - 2026-12-28

Hearthside v3.1.0 — Card Room Expansion & Board Games expands the family tabletop with **Cribbage**, **Rummy 500**, a new **Board Games** shelf (**Connect Four**, **Checkers**, **Reversi**), two hand-crafted SVG decks, offline banter audio caching, and comprehensive pre-release security & game-logic hardening.

### Card Room Expansion

- **Cribbage (`engine/cards/cribbage`):** 2–4 player (2v2 partnership) Cribbage with an heirloom SVG pegboard (121-pt & 61-pt tracks, Skunk & Double Skunk tracking), itemized hand/crib scoring breakdown, His Heels / His Nobs, pegging 15/31/Go/runs, and optional Muggins mode.
- **Rummy 500 (`engine/cards/rummy500`):** 2–4 player Rummy 500 with a fanned discard pile and buried pickup enforcement, shared table melds & layoffs, optional Jokers & Rummy Bonus, stock exhaustion handling, deadwood subtraction, and exact tie detection.

### Board Games Shelf (`packages/board-table`, `engine/board`)

- **Connect Four**, **Checkers**, and **Reversi** compiled to pure-Go WebAssembly with Solo vs. CPU (Easy/Medium/Hard), Open Family Tables WebSocket multiplayer, family leaderboards (`board` & per-game standings), and procedural board foley.
- Configurable house rules: Connect Four (`7×6` / `8×7`), Checkers (`Forced Jump`, `Flying Kings`), and Reversi (`Cross` / `Parallel` openings, legal-move hints).

### New SVG Decks

- **Woodland Cozy (`woodland_cozy`):** Cozy illustrated animal courts and Raccoon Jester paired with the `woodland_quilt` card back.
- **Retro Arcade (`retro_arcade`):** Crisp pixel-art courts, Jester, and monospace corner indices paired with the `arcade_cabinet` card back.

### Polish & Security

- **Offline Banter Audio:** Runtime caching for character voice clips via Workbox `RangeRequestsPlugin` (`statuses: [200]`) with an isolated `manifest.json` cache, graceful offline fallback, and React `<StrictMode>` audio lifecycle resilience.
- **UI & Gameplay Fixes:** Mobile viewport-clamped banter bubbles, Rummy 500 GPU-transform hover/layout stability, stacked mobile Reversi score labels, `CribbagePegboard` milestone de-overlap, and randomized default CPU opponent selection across all 11 table games.
- **Pre-Release Audit Hardening:** Unvalidated WASM `GameState` guards with `recover()` across all 5 v3.1.0 engines, Cribbage explicit Go & Muggins leak/bypass fixes, Rummy 500 14-card Joker run & infinite reshuffle fixes, Checkers 40-move Man-advance reset & Flying Kings forced-continuation fixes, Connect Four bot data-race fix, 4p Cribbage partnership win stats fix, and win-only highlight validation.

## [3.0.0] - 2026-12-26

Hearthside v3.0.0 — The Family Card Room brings a complete, offline-ready family card room alongside a tactile visual overhaul, voiced CPU characters, themeable SVG decks, and real-time multiplayer tables.

### 6 Complete Card Games (Solo vs. CPU & Online Family Tables)

- **Crazy Eights**, **Go Fish**, **Hearts**, **Euchre**, **Spades**, and **Gin Rummy** powered by the Go/WASM card engine (`engine/cards`).
- **Multi-Round Scoring & Optional House Rules:** Configure target scores, draw rules, Shoot the Moon (`+26 Others` / `-26 Self`), Jack of Diamonds (`-10`), Stick the Dealer, Farmer's Hand, Blind Nil, Sandbag Penalties, Straight/Oklahoma Gin, and accurate tie handling across all games.
- **In-Game `?` How to Play Drawer:** Quick reference for active house rules, turn flow, and scoring without leaving the table.

### 8 Voiced CPU Characters & Tabletop Audio

- **Meet the Cast:** Zorp, Pip, Aurelia, Barnaby, Nana Ruth, Leo, Captain Sal, and Maya — each with custom 2D portraits, distinct playstyles, and **Google Cloud Chirp 3: HD** voice lines (`.ogg` Opus) with `toSpokenText` natural speech processing.
- **Banter & Pacing Controls:** Configurable banter frequency (`Off`, `Rare`, `Normal`, `Chatty`), captions, CPU speed, wait-for-banter pacing, and server-enforced family/adult banter tiers.
- **Unified Music & Foley Engine:** 5 distinct ambient tabletop tracks (`Fireside Acoustic`, `Evening Lounge`, `Cabin Jazz`, `Rainy Parlor`, `Parlor Ragtime`) plus `Auto (Seasonal)` holiday music and procedural card foley.

### Themeable SVG Decks & Warm Hearthside UI

- **Staged SVG Deck Registry:** 4 built-in decks (**Classic Ivory**, **Crisp High-Contrast**, **Royal Hearth**, **Midnight Gilded**) featuring classic SVG Jack, Queen, King, and Joker court art, paired with 4 card backs and 4 table surfaces.
- **Play Screen & Settings Overhaul:** Featured Games carousel, category filter tabs, unified Warm Hearthside tactile design system (Light & Dark modes), and focused Settings sub-pages with unclipped deck previews.
- **Mobile & Offline Polish:** Single-row mobile header, scrollable mobile table setup, and local-first offline completion + background sync for all 7 daily puzzles.

### Family Multiplayer, Leaderboards & Hardening

- **Open Family Tables & CPU Takeover:** One-tap join for active family tables, real-time WebSocket sync, and host-controlled CPU takeover if a player disconnects.
- **Card Game Leaderboards:** Dedicated `Family Card Room Standings` with per-game filter chips and match stats.
- **Security & Game Logic Audits:** Full pre-release review covering private hand isolation, session/role enforcement, SQLite query safety, deck conservation, and scoring edge cases.

## [2.3.0] - 2026-12-19

Seven-game family suite release (`v2.3.0`) adding five new pure-Go/WASM games (**Word Search**, **Lettergrid**, **Nonograms**, **Clearings**, **Crowns**) alongside **Sudoku** and **Wordtiles**, with horizontally scrollable **Play** and **Leaderboards** navigation, authoritative Daily leaderboards, and real-time spoiler-free Head-to-Head races across all seven games.

### Added & Changed

- **Word Search (Phase 11):** Pure-Go/WASM engine with family-safe themed word packs, Easy (`8×8`), Medium (`10×10`), and Hard (`12×12`) grids, smooth straight-line drag selection, Daily leaderboards (`elapsedMs ASC`), and spoiler-free H2H races.
- **Lettergrid (Phase 12):** Pure-Go/WASM Boggle-style engine with `Qu` tiles, prefix-trie DFS solver, Easy (`4×4 · 2m`) and Hard (`5×5 · 3m`) modes, post-game word breakdown, Daily leaderboards (`score DESC`), and timed H2H matches with unique/shared/missed breakdowns.
- **Nonograms (Phase 13):** Pure-Go/WASM picture-logic engine combining curated cozy pixel art and line-solvable procedural boards across Easy (`5×5`), Medium (`10×10`), and Hard (`15×15`), optional **Flag Wrong Cell** assist, picture-reveal Victory modal, Daily leaderboards, and spoiler-free H2H races.
- **Clearings (Phase 14):** Pure-Go/WASM no-guess Minesweeper engine with guaranteed safe 3×3 opening clearings across Easy (`8×8`), Medium (`12×12`), and Hard (`16×16`), Dig/Flag/Chord controls, Daily leaderboards, and server-authoritative H2H races with mine secrecy and `DNF` standings.
- **Crowns (Phase 15):** Pure-Go/WASM Queens / Star Battle engine generating 4-connected contiguous colored regions with guaranteed unique solutions (`CountSolutions == 1`) across Easy (`6×6`), Medium (`8×8`), and Hard (`10×10`), tap-to-cycle and drag-to-cross controls, optional **Auto-Cross** and **Highlight Conflicts** assists, Daily leaderboards, and spoiler-free H2H races.
- **Scalable 7-Game Shell:** Horizontally scrollable **Daily Puzzles** and **Leaderboards** game selectors, 4:3 Matte Ceramic cover art for every game registered in `assets/manifest.json`, and 4-theme/mode WCAG 2.1 AA Playwright Axe verification across the suite.

## [2.2.0] - 2026-12-13

Wordtiles & multi-game release (`v2.2.0`) bringing a pure-Go/WASM Wordtiles engine, 4-, 5-, and 6-letter games plus Quordle, a multi-game Play and Leaderboards shell, Family Word Challenges, and Head-to-Head Word Races.

### Added & Changed

- **Wordtiles Engine & Modes:** Pure-Go standard-library engine compiled to WebAssembly for offline play, with 4-, 5-, and 6-letter modes, tiered dictionaries, duplicate-letter evaluation, Hard Mode, Daily and Practice play, and Quordle.
- **Multi-Game Shell:** Added multi-game Play and Leaderboards destinations while preserving the plugin boundary between the shell and game-specific rules.
- **Family Word Challenges:** Household members can create validated 4-, 5-, or 6-letter challenges using the mode dictionaries.
- **Head-to-Head Word Races:** Added private 2–4 player Wordtiles races with spoiler-free progress and verified podium rankings.

## [2.1.0] - 2026-12-12

Multiplayer & puzzle-variety release (`v2.1.0`) introducing real-time Head-to-Head Sudoku races over WebSockets, mixed symmetric and asymmetric (`SymmetryMixed`) puzzle generation across Go and WebAssembly, tuned Easy gameplay, and first-run onboarding + sync polish.

### Added & Changed

- **Real-Time Head-to-Head Sudoku Races (Phase 9):**
  - Pure-Go WebSocket room manager (`services/api/internal/rooms`, `github.com/coder/websocket`) supporting 2–4 player private races via unambiguous 6-character codes and `/?room=<CODE>` deep links (`D48`, `D49`).
  - Shared freshly generated `SymmetryMixed` puzzles with synchronized 3-2-1 countdowns, configurable `hintsAllowed` rule enforcement, spoiler-free live completion progress percentages (`H2HOpponentStrip`, `D50`), and authoritative cell-for-cell `solutionGrid` finish validation + Match Podium rankings with host **Rematch** (`D51`).
  - Reconnect resiliency (`RoomClient`, `D52`) with a server-side 60-second active-player disconnect grace window, unlimited finished-player podium wait window, automatic screen-wake (`visibilitychange` / `pageshow`) standings resync, and local `h2h:` IndexedDB board recovery.
  - Verified end-to-end with Go `-race` WebSocket tests, two-device desktop/mobile Playwright E2E coverage (`apps/web/e2e/h2h-race.spec.ts`), and 4-theme/mode WCAG 2.1 AA audits.

- **Mixed-Symmetry & Asymmetric Sudoku Generation:**
  - Added `SymmetryRotational`, `SymmetryAsymmetric`, and `SymmetryMixed` generation modes in `engine/sudoku`, regenerated the balanced 50/50 v2 starter bank while preserving authoritative backward compatibility with legacy v1 starter-bank IDs, rolled out `SymmetryMixed` Daily parity cutover across Go and WASM (`>= 2026-12-13`), and enabled `SymmetryMixed` for server bank replenishment and WASM overflow puzzles.
  - Tuned Easy difficulty for smoother Auto-Show play, softened matching-note highlights, and added a toggle to disable matching-note highlighting altogether.

- **Onboarding, Mobile Polish & Sync Fixes:**
  - Guided first-run Welcome onboarding offering immediate offline creation with customizable avatar and nickname or household Sign In / Redeem Invite, plus editing support for the initial profile.
  - Improved mobile Household Profiles layout alignment, synced updated profile avatars cleanly to locally linked devices, and eliminated self-push cloud sync echo notifications.

## [2.0.0] - 2026-12-12

Connected, hardened family release (`v2.0.0`) adding an optional self-hosted Go + SQLite home-server backend, cloud save & stats sync, household/friends leaderboards, Matte Ceramic & Painted Wood artwork, and production security/backup hardening while keeping offline-first play 100% functional without signing in.

### Added & Changed

- **Backend & Household Accounts (Phase 4):**
  - Single-container Go API + pure-Go SQLite (`CGO_ENABLED=0`, WAL mode, embedded migrations) serving both the REST API and pre-compressed PWA static assets (`HEARTHSIDE_WEB_DIR=/srv/web`), paired with Docker Compose & Traefik configuration.
  - Invite-only **Email + Argon2id** authentication and optional generic **OIDC** (Discovery + PKCE), HttpOnly SameSite cookies, CSRF origin validation, household child profiles, and non-destructive local-to-household profile linking (`D29`).
  - Server-side puzzle bank replenishment and canonical Daily Puzzle seed parity (`D28`) with transparent offline WASM fallback.

- **Cloud Save & Stats Sync (Phase 5):**
  - Server-assigned monotonic save revisions per `(profileId, gameId, slot)` (`D30`), automatic resolution when one copy is completed, and an accessible **Resolve Sync Conflict** modal (`SyncConflictModal`) on true active divergence.
  - Append-only idempotent puzzle record log (`D31`) for lossless completion stats and Daily streak recomputation across devices, durable IndexedDB dirty/outbox queueing (`D33`), first-link local backfill (`D34`), and split preference sync keeping audio mute/volume device-local (`D32`).

- **Leaderboards & Family Features (Phase 6):**
  - Authoritative server-side solution validation (`D35`) for Daily and Per-Puzzle leaderboards ranked by solve time and hints used (`D36`) with a **No-Hint Only** toggle.
  - **Household** and **Friends** visibility scopes with per-profile `friendsVisible` defaulting OFF for child profiles (`D37`), **Today's Family Daily** progress summary, strict nickname guardrails + kid-friendly **Preset Nickname Picker** (`D38`), zero free-text sharing, and an offline leaderboard submission outbox (`D39`).

- **App-Quality UI/UX & Art Pass (Phase 6.5):**
  - Responsive 4-destination shell navigation (**Play**, **Leaderboards**, **Family**, **Settings**) with a mobile Bottom Tab Bar (`< 768px`) and desktop/tablet Left Navigation Rail (`>= 768px`) that hides automatically during active `100dvh` gameplay (`D41`).
  - Dedicated screens including a featured Daily Hero card, Continue Playing card, _"Who's Playing?"_ quick switcher, and segmented Settings cards (`D42`) with live Clean Minimal and Warm Hearthside theme previews.
  - Matte Ceramic & Painted Wood artwork (`hearthside-mark.webp`, `daily-banner.webp`, `sudoku-cover.webp`, PWA `192`/`512`/maskable icons, and 10-character portrait avatar pack) fully documented in `assets/manifest.json` (`D40`) and precached offline.

- **Hardening, Operations & Release 2.0 (Phase 7):**
  - Tiered zero-dependency in-memory token-bucket rate limiter with `HEARTHSIDE_TRUSTED_PROXIES` header validation (`D44`), WASM-safe `Content-Security-Policy` + security headers + conditional HSTS (`D45`), and hardened non-root (`10001:10001`), `read_only: true`, `cap_drop: [ALL]` container defaults.
  - WAL-safe online snapshot CLI mode (`-backup <path>` using `VACUUM INTO` + `PRAGMA integrity_check`), 7-daily/4-weekly retention script (`scripts/backup-hearthside.sh`), and tested restore/rollback runbook (`docs/ops/backup-and-restore.md`) (`D46`).
  - Automated `log/slog` PII-free audit tests, 20-client concurrent load test verifying zero `SQLITE_BUSY` errors and sub-10ms non-race p95 latency (`D47`), and unified `2.0.0` versioning across workspaces and `/api/v1/healthz`.

## [1.0.0] - 2026-11-27

First complete offline-first release of Hearthside and Sudoku (`v1.0.0`), targeting Windows 10/11, Linux, Android phones/tablets, and evergreen browsers as an installable PWA.

### Added

- **Offline PWA Shell (`apps/web`, `packages/game-core`):**
  - Installable Vite PWA (`vite-plugin-pwa`) with Workbox precaching of all JS, CSS, self-hosted variable fonts, icons, and Standard Go WASM artifacts.
  - Framework-agnostic `GamePlugin` registry contract in `packages/game-core` isolating game plugins from shell chrome, profiles, audio, and storage.
  - IndexedDB persistence (`hearthside-db`) with `navigator.storage.persist()` support and JSON save backup Export/Import.
  - Local same-device profiles (display name, preset SVG avatar & accent color, quick header switcher) isolating saves, stats, themes, and Sudoku settings per profile.
  - Centralized `1.0.0` app version display alongside Go engine version in Settings & Developer Diagnostics, plus dynamic `<meta name="theme-color">` synchronization across theme/mode switches.
  - Privacy-first baseline: zero analytics, telemetry, ads, external network fetches, or free-text sharing.

- **Design System & Themes (`packages/ui`):**
  - Dual themes (**Clean Minimal** and **Warm Hearthside**) in **Light** and **Dark** modes powered exclusively by semantic `--hs-*` CSS custom properties and locally bundled `@fontsource-variable/plus-jakarta-sans` and `@fontsource-variable/fraunces` fonts.
  - Locked `100dvh` zero-scroll gameplay viewport with `0px` vertical board shift, purpose-built Phone Portrait, Tablet Portrait, Tablet Landscape / 4K Desktop breakpoints, and Phone Landscape orientation guard.
  - Shared `useFocusTrap` hook supporting `Tab`/`Shift+Tab` wrapping, `Escape` dismissal, nested dialog stacking, and focus restoration.

- **Pure-Go Sudoku Engine (`engine/sudoku` -> WebAssembly):**
  - Allocation-free 81-cell board with MRV backtracking uniqueness solver (`CountSolutions`) and deterministic seeded generator.
  - Logical solver & grader spanning Easy (`naked_single`, `hidden_single`), Medium (`pointing_line`, `box_line_reduction`, pairs, triples), and Hard (`skyscraper`, `x_wing`, `w_wing`, `xy_wing`, `swordfish`) techniques.
  - Pre-generated & verified 150-puzzle starter bank (`starter-bank.json`, 50 per tier) plus seamless deterministic WASM overflow generation and deterministic offline Daily Puzzles seeded from `(YYYY-MM-DD, difficulty, engineVersion)`.

- **Sudoku Gameplay & Accessibility (`games/sudoku`):**
  - Vector-crisp borderless 9×9 grid with SVG interior/box overlay, Pointer Events (touch, S Pen/stylus, mouse), and full keyboard navigation (arrow keys with roving focus, `1–9`, `Backspace`/`Delete`, `N`, `A`, `H`, `P`/`Escape`, `Ctrl+Z`/`Ctrl+Y`).
  - Independent `manualNotes` and `Auto-Show` candidate overlay (`D8`, `D12`, `D20`), preserving manual notes across peer placements and Auto-Show toggles.
  - Split mistake-checking toggles (`flagDuplicateConflicts` + kid-friendly `flagWrongValues`), non-punishing **Check Board**, 4-tier progressive WASM hints with wrong-entry guard, Pause curtain with auto-pause on `visibilitychange`, per-profile Statistics modal, and Victory modal.
  - Reduced-motion-safe GPU-composited micro-interactions (digit pop-in, completed-unit sweep + `unitComplete` cue, conflict/wrong micro-shake, victory wave) gated behind `@media (prefers-reduced-motion: no-preference)`.
  - WCAG 2.1 AA compliance verified via `@axe-core/playwright` across all views and modals in all 4 theme×mode combinations, concise cell `aria-label` note readouts, and `aria-live="polite"` gameplay status announcements.

- **Web Audio Engine (`apps/web/src/audio/`):**
  - Gesture-unlocked Web Audio synthesized SFX (`tap`, `place`, `note`, `erase`, `conflict`, `hint`, `unitComplete`, `win`).
  - Procedural per-theme ambient music engine (`ProceduralAmbientMusicChannel` behind an extensible `MusicChannel` interface) with **Clean Minimal** pentatonic/major-7th textures and **Warm Hearthside** low-passed felt-piano chords, click-free linear gain fades, live crossfading, and automatic pause/resume on `visibilitychange`.
