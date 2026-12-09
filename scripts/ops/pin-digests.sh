#!/usr/bin/env bash
# Resolves digests for the base images used by this repository.
#
#   scripts/ops/pin-digests.sh            print NODE_IMAGE / POSTGRES_IMAGE / CADDY_IMAGE pinned values
#   scripts/ops/pin-digests.sh --write    ALSO rewrite the tag defaults in Dockerfile, docker/backup/Dockerfile
#                                         compose.yaml, compose.dev.yaml and the ci.yml service images, then review `git diff` and COMMIT the result
#
# Must be run (and the diff committed) before the first release; Dependabot then keeps the digests
# fresh (.github/dependabot.yml). For CI, set the repository variable CI_POSTGRES_IMAGE to the printed
# POSTGRES_IMAGE value. Needs network + Docker (owner machine or CI).
set -Eeuo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

resolve() { # $1 = image:tag
  local d
  d="$(docker buildx imagetools inspect "$1" --format '{{json .Manifest.Digest}}' | tr -d '"')"
  [ -n "$d" ] || { echo "could not resolve $1" >&2; exit 1; }
  echo "${1}@${d}"
}

NODE="$(resolve node:26-bookworm-slim)"
PG="$(resolve postgres:18-bookworm)"
CADDY="$(resolve caddy:2-alpine)"
echo "NODE_IMAGE=$NODE"
echo "POSTGRES_IMAGE=$PG"
echo "CADDY_IMAGE=$CADDY"

if [ "${1:-}" = "--write" ]; then
  sed -i.bak "s|^ARG NODE_IMAGE=.*|ARG NODE_IMAGE=${NODE}|" Dockerfile
  sed -i.bak "s|^ARG POSTGRES_IMAGE=.*|ARG POSTGRES_IMAGE=${PG}|" docker/backup/Dockerfile
  sed -i.bak \
    -e "s|\${NODE_IMAGE:-[^}]*}|\${NODE_IMAGE:-${NODE}}|g" \
    -e "s|\${POSTGRES_IMAGE:-[^}]*}|\${POSTGRES_IMAGE:-${PG}}|g" \
    -e "s|\${CADDY_IMAGE:-[^}]*}|\${CADDY_IMAGE:-${CADDY}}|g" compose.yaml
  sed -i.bak "s|\${POSTGRES_IMAGE:-[^}]*}|\${POSTGRES_IMAGE:-${PG}}|g" compose.dev.yaml
  sed -i.bak "s|\${POSTGRES_IMAGE:-[^}]*}|\${POSTGRES_IMAGE:-${PG}}|g" scripts/ops/test-pg.sh scripts/ops/restore-drill.sh
  sed -i.bak "s|postgres:18-bookworm@sha256:[0-9a-f]*|${PG}|g" .github/workflows/ci.yml
  rm -f .github/workflows/ci.yml.bak Dockerfile.bak docker/backup/Dockerfile.bak compose.yaml.bak compose.dev.yaml.bak scripts/ops/test-pg.sh.bak scripts/ops/restore-drill.sh.bak
  echo "rewritten; review with: git diff Dockerfile docker/backup/Dockerfile compose.yaml compose.dev.yaml .github/workflows/ci.yml" >&2
fi
