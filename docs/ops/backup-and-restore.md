# Hearthside Backup, Restore, and Rollback Runbook

This runbook covers WAL-safe online SQLite backups, scheduled retention, verified restore drills, and versioned release upgrades/rollbacks on Ubuntu hosts running Docker Compose (`deploy/docker-compose.yml`).

Because Hearthside runs SQLite in **WAL mode** (`hearthside.db`, `hearthside.db-wal`, `hearthside.db-shm`), **never** copy the live `.db` file with `cp` while the container is running. Always take snapshots through `/server -backup <path>`, which runs `VACUUM INTO` followed by `PRAGMA integrity_check` without stopping the server (D46).

---

## 1. Prerequisites & Backup Mount Setup

The hardened container runs as non-root UID/GID `10001:10001` (`hearthside:hearthside`) with a read-only root filesystem and only `/data` writable.

Create the host backup directory and grant ownership to UID/GID `10001`:

```bash
sudo mkdir -p /var/backups/hearthside/daily /var/backups/hearthside/weekly
sudo chown -R 10001:10001 /var/backups/hearthside
sudo chmod 0750 /var/backups/hearthside /var/backups/hearthside/daily /var/backups/hearthside/weekly
```

Expose `/var/backups/hearthside` inside `/data/backups` using `deploy/docker-compose.override.yml`:

```yaml
services:
  hearthside:
    volumes:
      - hearthside_data:/data
      - /var/backups/hearthside:/data/backups
```

Apply the override and verify the mount:

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.override.yml up -d
```

### Manual One-Off Snapshot

```bash
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.override.yml \
  exec -T hearthside /server -backup "/data/backups/daily/hearthside-$(date -u +%Y-%m-%d)-manual.db"
```

Note: `-backup` intentionally refuses to overwrite an existing destination file and verifies `PRAGMA integrity_check == "ok"` before returning exit `0`.

---

## 2. Automated Backups & Off-Host Sync

Use `scripts/backup-hearthside.sh`, which captures a daily snapshot, copies Sunday (`DAY_OF_WEEK=7`) snapshots to `weekly/`, and retains **7 daily** and **4 weekly** files.

### Option A: Systemd Timer (Recommended on Ubuntu)

`/etc/systemd/system/hearthside-backup.service`:

```ini
[Unit]
Description=Hearthside SQLite Online Backup
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
WorkingDirectory=/opt/hearthside
Environment=COMPOSE_FILE=deploy/docker-compose.yml
Environment=BACKUP_DIR=/var/backups/hearthside
ExecStart=/opt/hearthside/scripts/backup-hearthside.sh
```

`/etc/systemd/system/hearthside-backup.timer`:

```ini
[Unit]
Description=Run Hearthside daily online SQLite backup

[Timer]
OnCalendar=*-*-* 03:15:00 UTC
Persistent=true
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
```

Enable and verify:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now hearthside-backup.timer
sudo systemctl list-timers hearthside-backup.timer
```

### Option B: Cron

```cron
15 3 * * * cd /opt/hearthside && BACKUP_DIR=/var/backups/hearthside /opt/hearthside/scripts/backup-hearthside.sh >> /var/log/hearthside-backup.log 2>&1
```

### Optional Off-Host Replication (NAS / Remote Host / Restic)

After `backup-hearthside.sh` finishes, replicate `/var/backups/hearthside` (already standalone WAL-free `.db` files) off-host:

```bash
# Example rsync over SSH to a NAS or secondary host:
rsync -avz --delete /var/backups/hearthside/ backup-host:/srv/backups/hearthside/

# Or with restic:
restic backup /var/backups/hearthside --tag hearthside
```

---

## 3. Restore Drill (Tested Procedure)

Run this drill on a staging directory or during maintenance to confirm backups restore cleanly:

1. **Verify the chosen snapshot before touching production data:**

   ```bash
   SNAPSHOT=/var/backups/hearthside/daily/hearthside-2026-12-12.db
   sqlite3 -readonly "$SNAPSHOT" "PRAGMA integrity_check;"
   # Must output: ok
   ```

2. **Stop the Hearthside container so no writers touch `/data/hearthside.db`:**

   ```bash
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.override.yml stop hearthside
   ```

3. **Resolve the Compose `/data` volume and back up the current volume state (`hearthside.db` plus `-wal`/`-shm` sidecars) to a safety folder:**

   > Because the Hearthside container runs on `gcr.io/distroless/static-debian12:nonroot` (no shell or `cp`/`rm` binaries), use a short-lived `alpine:3.21` helper container to inspect and copy files in the Docker volume.

   ```bash
   DATA_VOL=$(docker inspect --format '{{ range .Mounts }}{{ if eq .Destination "/data" }}{{ .Name }}{{ end }}{{ end }}' \
     "$(docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.override.yml ps -a -q hearthside)")
   SAFETY_DIR="/var/backups/hearthside/pre-restore-$(date -u +%Y%m%dT%H%M%SZ)"
   mkdir -p "$SAFETY_DIR"
   docker run --rm -v "${DATA_VOL}:/data:ro" -v "${SAFETY_DIR}:/safety" alpine:3.21 \
     sh -c 'cp -a /data/hearthside.db* /safety/ && ls -lh /safety/'
   ```

4. **Replace `/data/hearthside.db` with the verified snapshot and remove stale `-wal` / `-shm` sidecars:**

   > **Important:** Leaving old `hearthside.db-wal` or `hearthside.db-shm` files alongside a restored database will replay stale WAL frames or corrupt the database. Always remove them before starting the container.

   ```bash
   docker run --rm -v "${DATA_VOL}:/data" -v "/var/backups/hearthside:/backups:ro" alpine:3.21 \
     sh -c 'rm -f /data/hearthside.db-wal /data/hearthside.db-shm && cp /backups/daily/hearthside-2026-12-12.db /data/hearthside.db && chown 10001:10001 /data/hearthside.db && chmod 0640 /data/hearthside.db'
   ```

5. **Start Hearthside and verify health + database integrity:**

   ```bash
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.override.yml up -d hearthside
   curl -fsS http://127.0.0.1:8082/api/v1/healthz
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.override.yml exec -T hearthside \
     /server -backup "/data/backups/daily/post-restore-verify-$(date -u +%Y%m%dT%H%M%SZ).db"
   ```

---

## 4. Release Upgrades & Rollback Procedure

1. **Tag the current working image before upgrading** (so rollback does not rely on rebuilding):

   ```bash
   CURRENT_IMAGE_ID=$(docker compose -f deploy/docker-compose.yml images -q hearthside)
   docker tag "$CURRENT_IMAGE_ID" hearthside:rollback-previous
   ```

2. **Take a pre-upgrade online backup:**

   ```bash
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.override.yml \
     exec -T hearthside /server -backup "/data/backups/daily/hearthside-pre-upgrade-$(date -u +%Y%m%dT%H%M%SZ).db"
   ```

3. **Build/pull and start the new release:**

   ```bash
   git pull --ff-only
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.override.yml up -d --build
   curl -fsS http://127.0.0.1:8082/api/v1/healthz
   docker compose -f deploy/docker-compose.yml logs --tail=50 hearthside
   ```

4. **Rollback if a release or migration misbehaves:**

   ```bash
   # 1) Check out previous git tag/commit (or switch image tag to hearthside:rollback-previous)
   git checkout <previous-release-tag>

   # 2) Restore the pre-upgrade SQLite snapshot cleanly (including removing -wal/-shm sidecars)
   #    following Section 3 steps 2–4 using the pre-upgrade backup file.

   # 3) Rebuild/start previous image and confirm /api/v1/healthz returns {"status":"ok",...}
   docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.override.yml up -d --build
   curl -fsS http://127.0.0.1:8082/api/v1/healthz
   ```
