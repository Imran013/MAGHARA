#!/usr/bin/env bash
# Runs ON THE HOST (piped over SSH by .github/workflows/deploy.yml, or by the owner by hand).
#
#   deploy.sh <app-image@sha256:...> <migrate-image@sha256:...>
#
# Order (deployment-strategy.md section 5): pull -> migrate (mg_owner, one-shot) -> up -> smoke ->
# on failure redeploy the previous release's digests. Migrations are expand/contract, so the previous
# image works against the migrated schema; there is no automatic schema rollback.
# Needs: /srv/maghara (or DEPLOY_DIR) containing compose.yaml, docker/, and a mode-600 .env.
set -Eeuo pipefail

APP_IMAGE_NEW="${1:?app image digest reference required}"
MIGRATE_IMAGE_NEW="${2:?migrate image digest reference required}"
case "$APP_IMAGE_NEW$MIGRATE_IMAGE_NEW" in
  *@sha256:*@sha256:*) ;;
  *) echo "images must be pinned by digest (name@sha256:...)" >&2; exit 2 ;;
esac

DEPLOY_DIR="${DEPLOY_DIR:-/srv/maghara}"
cd "$DEPLOY_DIR"
[ -f .env ] || { echo ".env missing in $DEPLOY_DIR" >&2; exit 1; }
[ "$(stat -c %a .env)" = "600" ] || { echo ".env must have mode 600" >&2; exit 1; }
mkdir -p releases

smoke() {
  # Inside the app container: readiness (DB reachable, migrations at head) and the home page.
  docker compose exec -T app node -e "
    const get = (p) => fetch('http://127.0.0.1:3000' + p, {signal: AbortSignal.timeout(5000)});
    (async () => {
      const ready = await get('/api/health/ready'); if (!ready.ok) throw new Error('ready ' + ready.status);
      const home = await get('/'); if (!home.ok) throw new Error('home ' + home.status);
    })().catch((e) => { console.error(String(e)); process.exit(1); });"
}

wait_smoke() {
  local i
  for i in $(seq 1 12); do smoke && return 0; sleep 5; done
  return 1
}

PREV_FILE="releases/current.env"
if [ -f "$PREV_FILE" ]; then PREV_APP="$(grep '^APP_IMAGE=' "$PREV_FILE" | cut -d= -f2-)"; PREV_MIG="$(grep '^MIGRATE_IMAGE=' "$PREV_FILE" | cut -d= -f2-)"; else PREV_APP=""; PREV_MIG=""; fi

export APP_IMAGE="$APP_IMAGE_NEW" MIGRATE_IMAGE="$MIGRATE_IMAGE_NEW"
echo "deploying app=$APP_IMAGE"
docker compose pull app migrate db caddy
docker compose build backup               # small local image (pg_dump + age); not published
docker compose up -d --no-build --wait db
docker compose run --rm --no-deps migrate           # db:migrate then db:grants as mg_owner; non-zero exit (set -e) aborts the deploy before `up`
docker compose up -d --no-build --remove-orphans

if wait_smoke; then
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  [ -f "$PREV_FILE" ] && cp "$PREV_FILE" releases/previous.env
  printf 'APP_IMAGE=%s\nMIGRATE_IMAGE=%s\nDEPLOYED_AT=%s\n' "$APP_IMAGE_NEW" "$MIGRATE_IMAGE_NEW" "$stamp" >"$PREV_FILE"
  cp "$PREV_FILE" "releases/$stamp.env"
  echo "deploy ok ($stamp)"
  exit 0
fi

echo "smoke failed" >&2
if [ -n "$PREV_APP" ]; then
  echo "rolling back to $PREV_APP" >&2
  export APP_IMAGE="$PREV_APP" MIGRATE_IMAGE="${PREV_MIG:-$MIGRATE_IMAGE_NEW}"
  docker compose up -d --no-build --no-deps app
  wait_smoke && echo "rollback ok" >&2 || echo "ROLLBACK ALSO FAILED: manual intervention required" >&2
else
  echo "no previous release recorded; manual intervention required" >&2
fi
exit 1
