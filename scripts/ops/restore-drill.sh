#!/usr/bin/env bash
# Restore drill (backup-recovery.md section 5). Run by the owner/devops on a machine with Docker.
#
#   scripts/ops/restore-drill.sh <dump-file> [--expected-migrations N]
#
# <dump-file> may be maghara-*.dump or maghara-*.dump.age (needs AGE_IDENTITY=/path/to/age-key.txt
# and the `age` binary). The sibling .sha256 file is verified when present.
#
# What it does: starts a THROWAWAY postgres:18 container (no published ports, tmpfs data, random
# throwaway passwords), bootstraps roles with the same script as production, restores the dump as
# mg_owner, re-applies scripts/db/grants.sql, runs scripts/db/verify-restore.sql, compares row
# counts with <dump>.counts.json, prints measured RTO, then destroys everything.
#
# It NEVER touches any existing database. Use dumps of demo data only on developer machines
# (backup-recovery.md section 7).
set -Eeuo pipefail

DUMP="${1:-}"
EXPECTED_MIGRATIONS=""
shift || true
while [ $# -gt 0 ]; do
  case "$1" in
    --expected-migrations) EXPECTED_MIGRATIONS="${2:?value required}"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done
[ -n "$DUMP" ] && [ -f "$DUMP" ] || { echo "usage: $0 <dump-file> [--expected-migrations N]" >&2; exit 2; }

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
IMAGE="${POSTGRES_IMAGE:-postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35}"
NAME="maghara-restore-drill-$$"
DB="maghara_restore"
T0=$(date +%s)
WORK="$(mktemp -d)"
FAILS=0
if command -v sha256sum >/dev/null; then SHA_CHECK="sha256sum -c"; else SHA_CHECK="shasum -a 256 -c"; fi

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

step() { printf '\n== %s\n' "$*"; }
fail() { echo "FAIL: $*" >&2; FAILS=$((FAILS + 1)); }
rand() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

step "1. verify checksum and decrypt"
CHECK_FILE="$DUMP"
if [ -f "${DUMP}.sha256" ]; then
  (cd "$(dirname "$DUMP")" && $SHA_CHECK "$(basename "$DUMP").sha256") || { echo "checksum mismatch" >&2; exit 1; }
else
  echo "warning: no ${DUMP}.sha256 next to the dump; checksum not verified" >&2
fi
PLAIN="$WORK/restore.dump"
case "$DUMP" in
  *.age)
    : "${AGE_IDENTITY:?set AGE_IDENTITY to the age private key file to restore an encrypted dump}"
    command -v age >/dev/null || { echo "age binary not found" >&2; exit 1; }
    age -d -i "$AGE_IDENTITY" -o "$PLAIN" "$DUMP" ;;
  *) cp "$CHECK_FILE" "$PLAIN" ;;
esac
COUNTS="${DUMP%.age}.counts.json"

step "2. start scratch PostgreSQL ($IMAGE), no published ports, tmpfs data"
SUPER_PW="$(rand)"; OWNER_PW="$(rand)"; APP_PW="$(rand)"; RO_PW="$(rand)"
docker run -d --name "$NAME" --network none \
  --tmpfs /var/lib/postgresql:rw,size=2g \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD="$SUPER_PW" -e POSTGRES_DB="$DB" \
  -e MG_OWNER_PASSWORD="$OWNER_PW" -e MG_APP_PASSWORD="$APP_PW" -e MG_READONLY_PASSWORD="$RO_PW" -e MG_ANALYTICS_PASSWORD="$(rand)" \
  -v "$ROOT/docker/postgres/init:/docker-entrypoint-initdb.d:ro" \
  "$IMAGE" >/dev/null
# The entrypoint restarts the server after the init scripts; wait for the final, stable server.
for _ in $(seq 1 90); do
  if docker logs "$NAME" 2>&1 | grep -q "PostgreSQL init process complete; ready for start up" \
     && docker exec "$NAME" pg_isready -q -U postgres -d "$DB" 2>/dev/null; then break; fi
  sleep 2
done
docker exec "$NAME" pg_isready -q -U postgres -d "$DB" || { echo "scratch database did not start" >&2; exit 1; }

step "3. restore as mg_owner"
docker cp "$PLAIN" "$NAME:/tmp/restore.dump"
docker exec -e PGPASSWORD="$OWNER_PW" "$NAME" \
  pg_restore --exit-on-error --no-owner --role=mg_owner -h 127.0.0.1 -U mg_owner -d "$DB" --jobs=4 /tmp/restore.dump
docker exec "$NAME" rm -f /tmp/restore.dump

step "4. grants and ANALYZE"
if [ -f "$ROOT/scripts/db/grants.sql" ]; then
  docker exec -i -e PGPASSWORD="$OWNER_PW" "$NAME" psql -v ON_ERROR_STOP=1 -h 127.0.0.1 -U mg_owner -d "$DB" <"$ROOT/scripts/db/grants.sql" \
    || fail "grants.sql failed"
else
  echo "warning: scripts/db/grants.sql not found yet (DBA task); skipping" >&2
fi
docker exec -e PGPASSWORD="$OWNER_PW" "$NAME" psql -h 127.0.0.1 -U mg_owner -d "$DB" -c "ANALYZE" >/dev/null

step "5. verification SQL"
if [ -f "$ROOT/scripts/db/verify-restore.sql" ]; then
  VARGS=()
  [ -n "$EXPECTED_MIGRATIONS" ] && VARGS+=(-v "expected_migrations=$EXPECTED_MIGRATIONS")
  docker exec -i -e PGPASSWORD="$OWNER_PW" "$NAME" psql -X -v ON_ERROR_STOP=1 "${VARGS[@]}" -h 127.0.0.1 -U mg_owner -d "$DB" \
    <"$ROOT/scripts/db/verify-restore.sql" || fail "verify-restore.sql reported errors (review output above; zero-row queries must be empty)"
else
  echo "warning: scripts/db/verify-restore.sql not found yet (DBA task); running generic checks only" >&2
fi
INVALID=$(docker exec -e PGPASSWORD="$OWNER_PW" "$NAME" psql -X -At -h 127.0.0.1 -U mg_owner -d "$DB" -c \
  "SELECT (SELECT count(*) FROM pg_constraint WHERE NOT convalidated) + (SELECT count(*) FROM pg_index WHERE NOT indisvalid)")
[ "$INVALID" = "0" ] || fail "$INVALID invalid constraints/indexes after restore"

if [ -f "$COUNTS" ]; then
  echo "comparing row counts with $(basename "$COUNTS")"
  for t in $(tr -d '{}"' <"$COUNTS" | tr ',' '\n' | cut -d: -f1); do
    want=$(tr -d '{}"' <"$COUNTS" | tr ',' '\n' | grep "^${t}:" | cut -d: -f2)
    got=$(docker exec -e PGPASSWORD="$OWNER_PW" "$NAME" psql -X -At -h 127.0.0.1 -U mg_owner -d "$DB" -c "SELECT count(*) FROM public.\"$t\"" 2>/dev/null || echo "missing")
    [ "$got" = "$want" ] && echo "  ok   $t=$got" || fail "row count $t: expected $want, got $got"
  done
else
  echo "warning: $(basename "$COUNTS") not found; row counts not compared" >&2
fi

T1=$(date +%s)
DUMP_MTIME=$(stat -c %Y "$DUMP" 2>/dev/null || stat -f %m "$DUMP")
step "result"
echo "restore duration (T1-T0): $((T1 - T0)) s   (add host provisioning + off-host fetch time to estimate RTO; target <= 4 h)"
echo "dump age at drill time:   $((T1 - DUMP_MTIME)) s   (RPO evidence; target <= 1 h + dump runtime at failure time)"
step "6. staff accounts (G-16: no staff login in drills)"
if [ -f "$COUNTS" ]; then
  want=$(tr -d '{}"' <"$COUNTS" | tr ',' '\n' | grep "^staff_users:" | cut -d: -f2 || true)
  got=$(docker exec -e PGPASSWORD="$OWNER_PW" "$NAME" psql -X -At -h 127.0.0.1 -U mg_owner -d "$DB" -c "SELECT count(*) FROM public.staff_users" 2>/dev/null || echo "missing")
  if [ -z "$want" ]; then echo "warning: staff_users not in the counts file; count not compared" >&2
  elif [ "$got" = "$want" ]; then echo "  ok   staff_users=$got matches the dump"
  else fail "staff_users count: expected $want, got $got"; fi
else
  echo "warning: no counts file; staff_users count not compared" >&2
fi
echo "No staff credentials are used or created. Manual smoke (see runbook): start the app image against this DB with"
echo "APP_ENV=staging, then expect GET /api/health/ready = 200 and POST /api/v1/admin/auth/login with a WRONG password"
echo "= the generic 401 (proves the auth path end to end). Issue no invite and seed no staff password on restored data."
if [ "$FAILS" -gt 0 ]; then echo "DRILL FAILED: $FAILS check(s) failed" >&2; exit 1; fi
echo "DRILL PASSED"
echo "log this result (date, dump id, duration, counts) in the drill log; scratch environment is destroyed on exit"
