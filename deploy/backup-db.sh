#!/usr/bin/env bash
# Dump the zewex_tools database to /var/backups/zewex-tools: daily dumps kept 2 days, predeploy dumps — only the newest one.
# (2026-12-10: 13 predeploy dumps of 6.7 GB each, kept for 48 hours, filled the disk to 99% in two days of frequent deploys.)
# (2026-12-17: the dump grew to 7 GB; 4 daily + 3 predeploy + one in progress took 49 GB and left 15 GB free, so retention was cut.)
# (2026-12-22: the disk filled up at 03:39 and the 7.4 GB nightly dump broke off half-written; retention cut again to 2 daily + 1 predeploy.)
# Installed on the server by deploy/deploy.sh; also run before every schema push.
# Runs as root: uses MariaDB unix-socket auth, falls back to the app credentials from .env.
# Usage: backup-db.sh [label]
set -euo pipefail
APP=/var/www/zewex_tools_usr/data/app
DEST=/var/backups/zewex-tools
KEEP_DAYS=2
PREDEPLOY_KEEP=1
PREDEPLOY_GAP_MIN=60
LABEL=${1:-daily}

# Several deploys in a row: one fresh predeploy dump covers them all.
if [ "$LABEL" = predeploy ] && [ -n "$(find "$DEST" -name '*-predeploy.sql.gz' -mmin -"$PREDEPLOY_GAP_MIN" 2>/dev/null | head -1)" ]; then
  echo "backup: predeploy dump younger than ${PREDEPLOY_GAP_MIN} min exists, skipping"
  exit 0
fi

# Parse DATABASE_URL with node (handles URL-encoded passwords), never with shell string ops.
{ read -r DB_USER; read -r DB_PASS; read -r DB_HOST; read -r DB_PORT; read -r DB_NAME; } < <(node "$APP/deploy/db-url.mjs" "$APP/.env")

DUMP=mysqldump
command -v mariadb-dump >/dev/null 2>&1 && DUMP=mariadb-dump
CLIENT=mysql
command -v mariadb >/dev/null 2>&1 && CLIENT=mariadb

mkdir -p "$DEST"
chmod 700 "$DEST"
OUT="$DEST/${DB_NAME}-$(date +%Y%m%d-%H%M%S)-${LABEL}.sql.gz"
OPTS=(--single-transaction --quick --routines --triggers)
# Free-space guard (2026-12-25: the dump reached 10 GB with ~11 GB free; a dump that fills the disk also breaks
# the portal and MariaDB). Skip the dump unless free space is the last dump's size + 20% + 3 GB.
LAST=$(find "$DEST" -name '*.sql.gz' -printf '%s\n' | sort -n | tail -1)
NEED=$(( ${LAST:-0} * 12 / 10 + 3 * 1024 * 1024 * 1024 ))
AVAIL=$(( $(df --output=avail -B1 "$DEST" | tail -1) ))
if [ "$AVAIL" -lt "$NEED" ]; then
  echo "backup SKIPPED ($LABEL, $(date '+%F %T')): free $((AVAIL / 1073741824)) GB, need $((NEED / 1073741824)) GB"
  exit 0
fi
# A dump that dies (disk full, killed) must not leave its half-written file eating the disk.
trap 'rm -f "$OUT.part"' ERR
if "$CLIENT" -e "select 1" >/dev/null 2>&1; then
  "$DUMP" "${OPTS[@]}" "$DB_NAME" | gzip -6 > "$OUT.part"
else
  MYSQL_PWD="$DB_PASS" "$DUMP" "${OPTS[@]}" --protocol=tcp -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" "$DB_NAME" | gzip -6 > "$OUT.part"
fi
chmod 600 "$OUT.part"
# The dump is written under a .part name and renamed when complete: a half-written file never counts as a backup
# and is never caught by a cleanup of *.sql.gz. Leftovers of dumps that died are removed after 3 hours.
mv "$OUT.part" "$OUT"
find "$DEST" -name '*.sql.gz.part' -mmin +180 -delete
# A dump of a real database is never tiny; refuse to count an empty file as a backup.
[ "$(stat -c %s "$OUT")" -gt 200 ] || { echo "backup looks empty: $OUT" >&2; exit 1; }
# Retention: daily dumps for KEEP_DAYS days; predeploy dumps — the newest PREDEPLOY_KEEP, whatever their age.
find "$DEST" -name "${DB_NAME}-*-daily.sql.gz" -mtime +$((KEEP_DAYS - 1)) -delete
ls -1t "$DEST"/"${DB_NAME}"-*-predeploy.sql.gz 2>/dev/null | tail -n +$((PREDEPLOY_KEEP + 1)) | while read -r f; do rm -f "$f"; done
echo "backup: $OUT ($(du -h "$OUT" | cut -f1))"
