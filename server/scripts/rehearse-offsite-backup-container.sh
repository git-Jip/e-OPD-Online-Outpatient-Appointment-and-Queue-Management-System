#!/bin/sh
set -eu

postgres_bin=/usr/lib/postgresql/17/bin
rehearsal_dir=$(mktemp -d /tmp/eopd-restore-rehearsal-XXXXXX)

cleanup() {
  "$postgres_bin/pg_ctl" -D "$rehearsal_dir/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf -- "$rehearsal_dir"
}

trap cleanup EXIT
trap 'exit 1' HUP INT TERM

"$postgres_bin/initdb" -D "$rehearsal_dir/data" --auth-local=trust --auth-host=trust --no-instructions >"$rehearsal_dir/init.log" 2>&1
"$postgres_bin/pg_ctl" -D "$rehearsal_dir/data" \
  -o "-h 127.0.0.1 -p 5434 -k $rehearsal_dir -c shared_buffers=32MB -c max_connections=10" \
  -l "$rehearsal_dir/postgres.log" start >/dev/null

OFFSITE_REHEARSAL_DATABASE_URL=postgresql://node@127.0.0.1:5434/postgres \
  node scripts/rehearse-offsite-backup.js
