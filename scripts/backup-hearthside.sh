#!/usr/bin/env bash
set -euo pipefail
umask 027

COMPOSE_FILE="${COMPOSE_FILE:-deploy/docker-compose.yml}"
SERVICE_NAME="${SERVICE_NAME:-hearthside}"
BINARY_PATH="${BINARY_PATH:-/server}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/hearthside}"
CONTAINER_BACKUP_DIR="${CONTAINER_BACKUP_DIR:-/data/backups}"
KEEP_DAILY="${KEEP_DAILY:-7}"
KEEP_WEEKLY="${KEEP_WEEKLY:-4}"
DATE_STAMP="${DATE_STAMP:-$(date -u +%Y-%m-%d)}"
DAY_OF_WEEK="${DAY_OF_WEEK:-$(date -u +%u)}"
FORCE_WEEKLY="${FORCE_WEEKLY:-0}"

log() {
  printf '%s [hearthside-backup] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

fail() {
  printf '%s [hearthside-backup] ERROR: %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
  exit 1
}

if ! [[ "$KEEP_DAILY" =~ ^[1-9][0-9]*$ ]]; then
  fail "KEEP_DAILY must be a positive integer (got: $KEEP_DAILY)"
fi
if ! [[ "$KEEP_WEEKLY" =~ ^[1-9][0-9]*$ ]]; then
  fail "KEEP_WEEKLY must be a positive integer (got: $KEEP_WEEKLY)"
fi
if ! command -v docker >/dev/null 2>&1; then
  fail "docker CLI not found in PATH"
fi

daily_dir="${BACKUP_DIR%/}/daily"
weekly_dir="${BACKUP_DIR%/}/weekly"
mkdir -p "$daily_dir" "$weekly_dir"

filename="hearthside-${DATE_STAMP}.db"
host_daily_file="${daily_dir}/${filename}"
container_daily_file="${CONTAINER_BACKUP_DIR%/}/daily/${filename}"

if [[ -e "$host_daily_file" ]]; then
  fail "refusing to overwrite existing daily snapshot: ${host_daily_file}"
fi

log "starting online SQLite backup for ${DATE_STAMP}"
docker compose -f "$COMPOSE_FILE" exec -T "$SERVICE_NAME" "$BINARY_PATH" -backup "$container_daily_file"

if [[ ! -s "$host_daily_file" ]]; then
  fail "expected non-empty snapshot at ${host_daily_file}"
fi
chmod 0640 "$host_daily_file"
log "daily snapshot verified: ${host_daily_file}"

if [[ "$DAY_OF_WEEK" == "7" || "$FORCE_WEEKLY" == "1" ]]; then
  host_weekly_file="${weekly_dir}/${filename}"
  if [[ ! -e "$host_weekly_file" ]]; then
    tmp_weekly="${weekly_dir}/.${filename}.tmp"
    cp "$host_daily_file" "$tmp_weekly"
    chmod 0640 "$tmp_weekly"
    mv "$tmp_weekly" "$host_weekly_file"
    log "promoted weekly snapshot: ${host_weekly_file}"
  else
    log "weekly snapshot already present: ${host_weekly_file}"
  fi
fi

prune_old_snapshots() {
  local dir="$1"
  local keep="$2"
  local idx=0

  while IFS= read -r file; do
    [[ -z "$file" ]] && continue
    idx=$((idx + 1))
    if (( idx > keep )); then
      rm -f -- "$file"
      log "pruned expired snapshot: ${file}"
    fi
  done < <(find "$dir" -maxdepth 1 -type f -name 'hearthside-*.db' | sort -r)
}

prune_old_snapshots "$daily_dir" "$KEEP_DAILY"
prune_old_snapshots "$weekly_dir" "$KEEP_WEEKLY"
log "backup and retention run completed"
