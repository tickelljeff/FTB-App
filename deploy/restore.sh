#!/usr/bin/env bash
# FTB database restore.
# Replaces the CURRENT FTB database with the contents of a backup archive.
# Usage: ./deploy/restore.sh /path/to/ftb-YYYY-MM-DD_HHMMSS.archive.gz
set -euo pipefail

cd "$(dirname "$(readlink -f "$0")")/.."
set -a; source ./.env; set +a

ARCHIVE="${1:-}"
if [ -z "$ARCHIVE" ] || [ ! -s "$ARCHIVE" ]; then
  echo "Usage: $0 /path/to/ftb-....archive.gz"
  echo "Available backups:"; ls -1t "$BACKUP_DIR"/ftb-*.archive.gz 2>/dev/null | head -20
  exit 1
fi

echo "This will REPLACE all data in database '$DB_NAME' with: $ARCHIVE"
read -r -p "Type RESTORE to continue: " ANSWER
[ "$ANSWER" = "RESTORE" ] || { echo "Cancelled."; exit 1; }

echo "Taking a safety backup of the current data first..."
./deploy/backup.sh

docker compose exec -T mongo mongorestore \
  --username "$MONGO_ROOT_USER" --password "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin \
  --nsInclude "$DB_NAME.*" --drop --archive --gzip < "$ARCHIVE"

docker compose restart backend
echo "Restore complete."
