#!/usr/bin/env bash
# Runs the PostgreSQL 18 integration tests (npm run test:pg).
#
#   * CI: TEST_DATABASE_URL is already set (job service container, roles bootstrapped and migrated by
#     earlier steps) -> runs vitest directly.
#   * Local: starts a THROWAWAY postgres:18 container (127.0.0.1 only, random port, tmpfs data, random
#     passwords), bootstraps roles with the production script, migrates as mg_owner, runs vitest
#     against it, then destroys the container. Needs Docker. Never touches an existing database.
set -Eeuo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

if [ -n "${TEST_DATABASE_URL:-}" ]; then
  exec npx vitest run "$@"
fi

IMAGE="${POSTGRES_IMAGE:-postgres:18-bookworm@sha256:e742a2668255221388004f3a42b6150a2103f5054ab3a4a93ae9e4f01e551c35}"
NAME="maghara-test-pg-$$"
DB="maghara_test"
rand() { head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
SUPER_PW="$(rand)"; OWNER_PW="$(rand)"; APP_PW="$(rand)"; RO_PW="$(rand)"; AN_PW="$(rand)"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker run -d --name "$NAME" -p 127.0.0.1::5432 \
  --tmpfs /var/lib/postgresql:rw,size=1g \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD="$SUPER_PW" -e POSTGRES_DB="$DB" \
  -e MG_OWNER_PASSWORD="$OWNER_PW" -e MG_APP_PASSWORD="$APP_PW" -e MG_READONLY_PASSWORD="$RO_PW" \
  -e MG_ANALYTICS_PASSWORD="$AN_PW" \
  -v "$PWD/docker/postgres/init:/docker-entrypoint-initdb.d:ro" \
  "$IMAGE" >/dev/null

# The entrypoint restarts the server after the init scripts; wait for the final, stable server.
ready=0
for _ in $(seq 1 90); do
  if docker logs "$NAME" 2>&1 | grep -q "PostgreSQL init process complete; ready for start up" \
     && docker exec "$NAME" pg_isready -q -U postgres -d "$DB" 2>/dev/null; then ready=1; break; fi
  sleep 1
done
[ "$ready" = 1 ] || { echo "test database did not start" >&2; docker logs "$NAME" 2>&1 | tail -20 >&2; exit 1; }

PORT="$(docker port "$NAME" 5432/tcp | head -n1 | sed 's/.*://')"
OWNER_URL="postgres://mg_owner:${OWNER_PW}@127.0.0.1:${PORT}/${DB}"
# Scoped to the migrate command only: DATABASE_URL/APP_ENV must not leak into the test run (the config
# tests read the process environment).
APP_ENV=test DATABASE_URL="$OWNER_URL" npm run --silent db:migrate
APP_ENV=test DATABASE_URL="$OWNER_URL" npm run --silent db:grants

export TEST_DATABASE_URL="$OWNER_URL"
export TEST_APP_DATABASE_URL="postgres://mg_app:${APP_PW}@127.0.0.1:${PORT}/${DB}"
npx vitest run "$@"
