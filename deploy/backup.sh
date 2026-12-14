#!/usr/bin/env bash
# FTB nightly database backup.
# Writes a compressed MongoDB archive to BACKUP_DIR (outside Docker) and removes old backups.
# Usage: ./deploy/backup.sh
set -euo pipefail

cd "$(dirname "$(readlink -f "$0")")/.."
set -a; source ./.env; set +a

: "${BACKUP_DIR:?BACKUP_DIR missing in .env}"
: "${BACKUP_RETENTION_DAYS:?BACKUP_RETENTION_DAYS missing in .env}"
KEEP_MIN=14   # always keep at least the 14 newest backups

mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y-%m-%d_%H%M%S)
FILE="$BACKUP_DIR/ftb-$STAMP.archive.gz"
TMP="$FILE.partial"
trap 'rm -f "$TMP"' EXIT   # never leave a half-written file behind

docker compose exec -T mongo mongodump \
  --username "$MONGO_ROOT_USER" --password "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin \
  --db "$DB_NAME" --archive --gzip --quiet > "$TMP"

# Refuse to keep an empty/failed dump
if [ ! -s "$TMP" ]; then
  rm -f "$TMP"
  echo "$(date) FTB backup FAILED (empty archive)" >&2
  exit 1
fi
mv "$TMP" "$FILE"
echo "$(date) FTB backup OK: $FILE ($(du -h "$FILE" | cut -f1))"

# Retention: delete backups older than BACKUP_RETENTION_DAYS, but never touch the KEEP_MIN newest
mapfile -t ALL < <(ls -1t "$BACKUP_DIR"/ftb-*.archive.gz 2>/dev/null)
for f in "${ALL[@]:$KEEP_MIN}"; do
  if [ -n "$(find "$f" -mtime +"$BACKUP_RETENTION_DAYS" -print)" ]; then
    rm -f "$f" && echo "Removed old backup: $f"
  fi
done
