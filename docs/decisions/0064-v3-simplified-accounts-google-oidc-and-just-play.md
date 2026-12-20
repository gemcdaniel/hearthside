# D64: v3.0.0 simplified 1-account-1-player auth, family approval, and Just Play

- **Status:** Confirmed
- **Date:** 2026-12-20
- **Context:** The v2.x household + email/password + sub-profile model introduced unnecessary onboarding friction, invite links, and separate Household vs. Friends leaderboard scopes for a small private family server. For `v3.0.0`, Hearthside simplifies identity so each approved Google account is one player, while preserving offline-first play for unauthenticated users.
- **Decision:**
  - **Google OIDC Only (`1 Account = 1 Player`):** Drop email+password auth and multi-profile household sub-accounts. Each approved Google account maps to a single row in `users`.
  - **Family Access Control:** `HEARTHSIDE_ADMIN_EMAIL` bootstraps the instance admin on first sign-in (`role = "admin"`, `status = "approved"`). Admins can pre-approve family emails (with an optional pre-set `isChild` flag) or approve/deny `pending` sign-ins. Unapproved (`pending` / `denied`) users receive `403` (`account_pending` / `account_denied`) on gameplay sync, leaderboard, challenge, and H2H room endpoints.
  - **Avatars:** Store the user's Google `picture` claim at login, proxy/cache it through `GET /api/v1/users/{id}/avatar` for offline PWA caching and CSP safety, and allow users to switch between `avatarSource: "google" | "preset"` (reusing Hearthside's preset avatar pack).
  - **Just Play (Offline):** Unauthenticated users can launch straight into local-only offline play (`guest` IndexedDB namespace) without leaderboards, H2H, or cloud sync.
  - **Unified Family Competition:** Because access is gated to approved family accounts, drop the separate Household vs. Friends split in favor of a single unified Family Leaderboard and H2H pool.
- **Consequences:**
  - `0009_v3_accounts.sql` cleanly transitions SQLite tables to key directly on `user_id`.
  - `services/api/internal/auth` drops password hashing and household/invite CRUD in favor of Google OIDC-only login, self-profile updates (`PATCH /api/v1/me`), and admin approval endpoints (`/api/v1/admin/*`).
