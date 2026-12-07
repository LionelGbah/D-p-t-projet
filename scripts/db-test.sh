#!/usr/bin/env bash
# Recrée une base locale, applique les migrations et exécute les scénarios de test.
# Usage : PGURL=postgres://tester:tester@localhost/postgres ./scripts/db-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PGURL="${PGURL:-postgres://tester:tester@localhost/postgres}"
DB=ideba_test
psql "$PGURL" -q -c "drop database if exists $DB" -c "create database $DB"
URL="${PGURL%/*}/$DB"
psql "$URL" -q -v ON_ERROR_STOP=1 -f supabase/tests/00_supabase_shim.sql
for f in supabase/migrations/*.sql; do
  echo "→ $f"; psql "$URL" -q -v ON_ERROR_STOP=1 -o /dev/null -f "$f"
done
for f in supabase/tests/[1-9]*.sql; do
  echo "→ $f"; psql "$URL" -q -v ON_ERROR_STOP=1 -o /dev/null -f "$f"
done
echo "✔ Migrations et scénarios OK"
