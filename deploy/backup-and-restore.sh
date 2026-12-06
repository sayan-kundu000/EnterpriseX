#!/usr/bin/env bash
set -euo pipefail

# EnterpriseX Database Backup & Restore Verification Script (Assessment 14)
BACKUP_DIR="${1:-./backups}"
mkdir -p "$BACKUP_DIR"
STAMP=$(date +%Y%m%d_%H%M%S)

if [ -n "${DATABASE_URL:-}" ]; then
  FILE="$BACKUP_DIR/enterprisex_pg_${STAMP}.sql.gz"
  echo "[backup] Dumping PostgreSQL database to $FILE..."
  pg_dump "$DATABASE_URL" | gzip > "$FILE"
  echo "[verify] Testing archive integrity..."
  gzip -t "$FILE"
  echo "[backup] Verified PostgreSQL backup: $FILE"
else
  FILE="$BACKUP_DIR/enterprisex_state_${STAMP}.json"
  echo "[backup] Snapshotting embedded store state to $FILE..."
  cp .data/enterprisex-state.json "$FILE"
  node -e "JSON.parse(require('fs').readFileSync('$FILE','utf8')); console.log('[verify] JSON state integrity valid');"
fi
