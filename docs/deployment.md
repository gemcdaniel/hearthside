# Hearthside Production Deployment (GHCR)

Hearthside ships as a single hardened, non-root `distroless` container (`ghcr.io/gemcdaniel/hearthside`) containing the Go HTTP/WebSocket API, SQLite engine, compiled Go WASM modules, and built Vite PWA assets (including audio clips and board illustrations).

---

## 1. Publishing a Release Image

`.github/workflows/release-containers.yml` builds and pushes `linux/amd64` images to GitHub Container Registry (`ghcr.io`) automatically using `GITHUB_TOKEN`:

```bash
git tag v3.3.0
git push origin v3.3.0
```

Each non-prerelease semver tag emits:

- `v3.3.0` and `3.3.0`
- `3.3`
- `latest`
- `sha-<shortsha>`

For dry-run verification or custom edge tags, trigger **Actions → Release Containers → Run workflow** with optional `tag` and `push` inputs.

---

## 2. Authenticating with GHCR on the Server

- **Public package (recommended):** Open the package in GitHub → **Package settings → Change visibility → Public**. No login is required on the Ubuntu host.
- **Private package:** Create a GitHub Personal Access Token (classic) with `read:packages` scope and sign in once on the host:

  ```bash
  echo "$GHCR_TOKEN" | docker login ghcr.io -u <github-username> --password-stdin
  ```

---

## 3. Deploying, Upgrading & Rolling Back

Copy `deploy/.env.example` to `deploy/.env` and configure your host, OIDC, and base URL settings.

```bash
# Back up SQLite before upgrading (see docs/ops/backup-and-restore.md)

# Deploy or upgrade to a pinned release tag
cd deploy
HEARTHSIDE_VERSION=v3.3.0 docker compose -f docker-compose.prod.yml pull
HEARTHSIDE_VERSION=v3.3.0 docker compose -f docker-compose.prod.yml up -d

# Check health status
docker compose -f docker-compose.prod.yml ps

# Roll back to a previous release tag
HEARTHSIDE_VERSION=v3.2.0 docker compose -f docker-compose.prod.yml pull
HEARTHSIDE_VERSION=v3.2.0 docker compose -f docker-compose.prod.yml up -d
```

To build directly from source on a local machine or dev server instead of pulling from GHCR:

```bash
docker compose -f deploy/docker-compose.yml up -d --build
```

---

## 4. Invite-Only Google Sign-In

Guest offline play always remains open. To restrict Google Sign-In to specific emails while keeping Guest play available:

```env
HEARTHSIDE_AUTH_INVITE_ONLY=true
HEARTHSIDE_ADMIN_EMAILS=admin@example.com,parent@example.com
```

- When `HEARTHSIDE_AUTH_INVITE_ONLY=true`, only bootstrap admins (`HEARTHSIDE_ADMIN_EMAILS`, or legacy `HEARTHSIDE_ADMIN_EMAIL`) and emails stored in SQLite (`invited_emails`) can sign in via Google OAuth. Uninvited attempts redirect to `/?auth_error=invite_only` with zero account or session rows created.
- Bootstrap admins can add or remove invited emails live (zero restart) in **Settings → Profile & Account → Invite Access Control**. Removing an invite immediately signs out that email's active sessions without deleting saved game history.
- Invites can also be pre-staged while `HEARTHSIDE_AUTH_INVITE_ONLY=false`.

For WAL-safe SQLite backups, restore procedures, and data safety notes, see [docs/ops/backup-and-restore.md](ops/backup-and-restore.md).
