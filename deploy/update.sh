#!/usr/bin/env bash
# FTB update: backup -> pull latest code from GitHub -> rebuild -> restart.
# The database lives in the "ftb_mongo-data" Docker volume and is NOT touched by this script.
# Usage: ./deploy/update.sh
set -euo pipefail

cd "$(dirname "$(readlink -f "$0")")/.."

echo "1/4 Backing up the database..."
./deploy/backup.sh

echo "2/4 Pulling latest code from GitHub..."
git pull --ff-only

echo "3/4 Rebuilding images..."
docker compose build

echo "4/4 Restarting with the new version..."
docker compose up -d
docker compose restart web   # make sure nginx serves the newly built app files
docker image prune -f >/dev/null

docker compose ps
echo "Update complete."
