#!/usr/bin/env bash
set -euo pipefail

DUMP_FILE="${1:?Usage: bootstrap-local-db.sh DUMP_FILE DATABASE_NAME DATABASE_OWNER}"
DATABASE_NAME="${2:?Usage: bootstrap-local-db.sh DUMP_FILE DATABASE_NAME DATABASE_OWNER}"
DATABASE_OWNER="${3:?Usage: bootstrap-local-db.sh DUMP_FILE DATABASE_NAME DATABASE_OWNER}"

[[ -r "$DUMP_FILE" && -f "$DUMP_FILE" ]] || { echo 'Readable dump file required.' >&2; exit 1; }
[[ "$DATABASE_NAME" =~ ^[A-Za-z0-9_]+$ ]] || { echo 'Invalid database name.' >&2; exit 1; }
[[ "$DATABASE_OWNER" =~ ^[A-Za-z0-9_]+$ ]] || { echo 'Invalid database owner.' >&2; exit 1; }

export PGHOST="${PGHOST:-/var/run/postgresql}"
export PGPORT="${PGPORT:-5432}"
export PGUSER="${PGUSER:-postgres}"

pg_restore --list "$DUMP_FILE" >/dev/null
RELATION_COUNT="$(psql --no-psqlrc --set ON_ERROR_STOP=1 --tuples-only --no-align --dbname "$DATABASE_NAME" --command "SELECT count(*) FROM pg_catalog.pg_class AS c JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace WHERE n.nspname NOT IN ('pg_catalog', 'information_schema') AND c.relkind IN ('r', 'p', 'v', 'm', 'S', 'f')")"
if [[ "$RELATION_COUNT" != '0' ]]; then
  echo "Database $DATABASE_NAME is not empty; refusing to restore over existing data." >&2
  exit 1
fi

pg_restore --single-transaction --exit-on-error --no-owner --no-acl --role="$DATABASE_OWNER" --dbname="$DATABASE_NAME" "$DUMP_FILE"
echo "Database bootstrap completed: $DATABASE_NAME"