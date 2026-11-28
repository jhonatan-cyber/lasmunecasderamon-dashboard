#!/usr/bin/env bash
set -euo pipefail

DATABASE_NAME="${1:?Usage: backup-local-db.sh DATABASE_NAME BACKUP_DIRECTORY [KEEP_DAYS]}"
BACKUP_DIRECTORY="${2:?Usage: backup-local-db.sh DATABASE_NAME BACKUP_DIRECTORY [KEEP_DAYS]}"
KEEP_DAYS="${3:-30}"

[[ "$DATABASE_NAME" =~ ^[A-Za-z0-9_]+$ ]] || { echo 'Invalid database name.' >&2; exit 1; }
[[ "$KEEP_DAYS" =~ ^[1-9][0-9]*$ ]] || { echo 'KEEP_DAYS must be a positive integer.' >&2; exit 1; }

export PGHOST="${PGHOST:-/var/run/postgresql}"
export PGPORT="${PGPORT:-5432}"
export PGUSER="${PGUSER:-postgres}"

umask 077
mkdir -p "$BACKUP_DIRECTORY"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DESTINATION="$BACKUP_DIRECTORY/dashboard-${DATABASE_NAME}-${TIMESTAMP}-$$.dump"
TEMP_FILE="$(mktemp "$BACKUP_DIRECTORY/.dashboard-${DATABASE_NAME}.XXXXXX")"
trap 'rm -f -- "$TEMP_FILE"' EXIT

pg_dump --format=custom --no-owner --no-acl --file "$TEMP_FILE" --dbname "$DATABASE_NAME"
pg_restore --list "$TEMP_FILE" >/dev/null
chmod 600 "$TEMP_FILE"
mv -- "$TEMP_FILE" "$DESTINATION"
find "$BACKUP_DIRECTORY" -maxdepth 1 -type f -name "dashboard-${DATABASE_NAME}-*.dump" -mtime "+$KEEP_DAYS" -delete

echo "Backup created: $DESTINATION"