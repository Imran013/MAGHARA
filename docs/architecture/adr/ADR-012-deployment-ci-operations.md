# ADR-012 — Docker Compose on one host, GitHub Actions CI, pg_dump backups, pino logs

- Status: Accepted (see DECISIONS.md) · Amended by ADR-016, ADR-020 (MG-025, proposed), ADR-021 (MG-027, accepted: DB log sink) · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept). Hosting purchase requires **owner approval** (Q-16). Security-engineer review of the pipeline recommended.

## Context
Brief: Docker-based deployment, CI/CD, backups and recovery, environment-based configuration, secure secrets — with no paid infrastructure without approval. Launch scale is one small business.

## Options
- Runtime platform: **single Linux VPS with Docker Compose** (cheap, portable, simple) vs Kubernetes (overkill) vs PaaS/serverless (Vercel: vendor coupling, function limits for jobs/uploads, paid for commercial use) vs managed containers (cost, complexity).
- TLS/proxy: **Caddy 2** (automatic HTTPS, static files, tiny config) vs Nginx + certbot (more moving parts) vs Traefik.
- CI: **GitHub Actions** (free tier for private repos, ubiquitous) vs GitLab CI vs none.
- Backups: **`pg_dump` custom format on schedule + off-host copy** vs pgBackRest/WAL-G PITR (better RPO, more ops; later) vs provider snapshots only.
- Logs: **pino** to stdout + Docker log rotation vs hosted observability (paid).

## Decision
- **Image:** multi-stage Dockerfile, runtime `node:26-bookworm-slim` pinned by digest, Next.js standalone output, non-root UID 10001, read-only root FS with writable `/tmp` and `MEDIA_ROOT`, `HEALTHCHECK` on `/api/health/live`, OCI labels (commit, build time). One image for all environments; config via env.
- **Compose services:** `caddy` (ports 80/443, `/media` static), `app` (Next.js + jobs), `db` (`postgres:18-bookworm`, volume, not published to host), `backup` (pg_dump schedule + media archive), optional `mailpit` in dev only.
- **Environments:** `local` (owner's machine via compose, or `next dev` with PGlite in the sandbox), `ci` (ephemeral), `staging` and `production` (same compose files + env-specific `.env` on the host, file mode 600, never in git). Staging/production are created only after owner approval.
- **Migrations:** `docker compose run --rm migrate` (the `migrate` image target runs `node --import tsx scripts/db/migrate.ts && node --import tsx scripts/db/grants.ts`; see ADR-020) before rolling the app (expand/contract per `database-engineering-practices`).
- **Deploy:** CI builds, scans, and pushes the image to GHCR tagged by commit SHA; deploy job (manual approval, GitHub environment) SSHes to the host, pulls the digest, runs migrations, restarts `app`, runs smoke checks, auto-rolls back to the previous digest on failure.
- **Backups:** hourly `pg_dump -Fc` kept 48 h, daily kept 30 days, weekly kept 12 weeks; media volume archived daily; off-host copy target chosen with the owner (Q-16); restore drill script `scripts/ops/restore-drill.sh` run monthly and before go-live. Proposed RPO ≤ 1 h, RTO ≤ 4 h.
- **Logs:** pino JSON to stdout; Docker `json-file` driver with rotation (10 MB × 5); retention 30 days (Q-15). Amended by ADR-021: a buffered DB sink (`ops.app_log`) is added alongside stdout.

## Consequences
- + Total infra cost = one VPS + off-host backup storage; fully portable between providers.
- − Single host is a single point of failure (RTO 4 h via restore); acceptable at launch, documented.
- − PITR not available until pgBackRest/WAL-G is added.
- Details: `deployment-strategy.md`.

## Revisit when
Revenue/traffic justifies HA (managed PostgreSQL, second app host, CDN), or RPO must be < 1 h.
