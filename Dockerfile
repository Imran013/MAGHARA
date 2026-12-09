# syntax=docker/dockerfile:1.7
#
# MAGHARA application image (ADR-012). One image for every environment; all
# configuration arrives through environment variables at runtime.
#
# Targets:
#   runtime  (default) Next.js standalone server, non-root, read-only-FS friendly
#   migrate            one-shot job image: full dependencies + sources, runs `node --import tsx scripts/db/migrate.ts && node --import tsx scripts/db/grants.ts`
#                      (no npm in this image) as mg_owner before the app rolls (never at app boot)
#
# Base image: exact tag by default. Pin by digest for releases:
#   scripts/ops/pin-digests.sh   (prints NODE_IMAGE=node:26-bookworm-slim@sha256:...)
#   docker build --build-arg NODE_IMAGE=<printed value> .
ARG NODE_IMAGE=node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c

# ---------------------------------------------------------------- base
FROM ${NODE_IMAGE} AS base
# Pull Debian security fixes published after the pinned base digest (Trivy gate, MG-054).
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    npm_config_update_notifier=false \
    npm_config_fund=false

# ---------------------------------------------------------------- deps
# Lockfile + manifest first so this layer is cached until dependencies change.
FROM base AS deps
COPY package.json package-lock.json .npmrc* ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
    npm ci

# ---------------------------------------------------------------- build
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# `public/` may be empty/absent in a fresh checkout; the runtime stage copies it.
RUN mkdir -p public \
 && npm run build

# ---------------------------------------------------------------- migrate
# Same code revision as the app image (built from the same `build` stage).
FROM build AS migrate
ARG GIT_SHA=unknown
ARG BUILD_TIME=unknown
LABEL org.opencontainers.image.title="maghara-migrate" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.created="${BUILD_TIME}" \
      org.opencontainers.image.licenses="UNLICENSED"
# drizzle-kit (dev tool, bundles its own esbuild Go binary with stdlib CVEs) is never invoked by migrate/grants.
RUN rm -rf node_modules/drizzle-kit node_modules/.bin/drizzle-kit
# Invokes the same scripts as `npm run db:migrate` / `db:grants` directly with node, so npm is not needed.
# Runtime executes `node` only: drop npm/npx/corepack (and npm's bundled deps) to shrink attack surface.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
ENV NODE_ENV=production \
    HOME=/tmp
USER 10001:10001
CMD ["sh", "-c", "node --import tsx scripts/db/migrate.ts && node --import tsx scripts/db/grants.ts"]

# ---------------------------------------------------------------- runtime
FROM ${NODE_IMAGE} AS runtime
ARG GIT_SHA=unknown
ARG BUILD_TIME=unknown
LABEL org.opencontainers.image.title="maghara" \
      org.opencontainers.image.description="MAGHARA storefront and admin (Next.js standalone)" \
      org.opencontainers.image.revision="${GIT_SHA}" \
      org.opencontainers.image.created="${BUILD_TIME}" \
      org.opencontainers.image.licenses="UNLICENSED"

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    MEDIA_ROOT=/data/media

# Pull Debian security fixes published after the pinned base digest (Trivy gate, MG-054).
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/*
# Runtime executes `node` only: drop npm/npx/corepack (and npm's bundled deps) to shrink attack surface.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

WORKDIR /app

# Fixed non-root identity. Writable paths: /tmp and /app/.next/cache (tmpfs in
# compose) and the media volume. Everything else is root-owned and read-only.
RUN groupadd --system --gid 10001 app \
 && useradd --system --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin app \
 && mkdir -p /data/media /app/.next/cache \
 && chown 10001:10001 /data/media /app/.next/cache

COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public

USER 10001:10001
EXPOSE 3000

# Liveness only (process answers; no dependency checks). Readiness is
# /api/health/ready and is used by deploy smoke tests, not by the container check.
HEALTHCHECK --interval=15s --timeout=3s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health/live',{signal:AbortSignal.timeout(2500)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

# Exec form: node is PID 1 and receives SIGTERM for graceful shutdown
# (compose also sets `init: true` and a 30 s stop grace period).
CMD ["node", "server.js"]
