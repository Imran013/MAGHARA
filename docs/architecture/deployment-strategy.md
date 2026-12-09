# MAĞARA — Deployment, Environments, Secrets, Backups

- Status: Accepted with ADR-012; updated 2026-12-08 by MG-025 (ADR-016 admin host, ADR-018 staff CLIs, ADR-019 secrets/sandbox guard, ADR-020 migrate image, media layout, role names per ADR-015). Decisions in ADR-012 (and ADR-003, ADR-009, ADR-014). Baseline rules: `delivery-pipeline-baseline` skill. **No paid infrastructure is created and nothing is deployed without the owner's approval (Q-16).**

## 1. Environments
| Env | Purpose | How it runs | Data |
|---|---|---|---|
| sandbox-dev | agents inside Claude Code | `next dev -H 127.0.0.1` (port 3000) with `APP_ORIGIN=http://localhost:3000`, `ADMIN_ORIGIN=http://admin.localhost:3000`, `DATABASE_URL=pglite://./.data/pglite`, `MAIL_TRANSPORT=file`, `PAYMENT_PROVIDER=sandbox`, `JOBS_ENABLED=false` (pg-boss needs `pg`; jobs invoked by test helpers) | demo seed (no staff credentials) |
| local | owner/full stack | `docker compose -f compose.yaml -f compose.dev.yaml up` (app, postgres:18, caddy on `localhost` + `admin.localhost`, mailpit) | demo seed; first Owner via `staff:bootstrap` |
| ci | verification | GitHub Actions; postgres:18 service; compose for E2E | ephemeral demo seed |
| staging | pre-release check (optional, after approval) | same compose on the VPS, separate DB/volume/domain (`staging.<domain>`, `admin.staging.<domain>`), behind basic auth/IP allowlist; sandbox payments allowed by `APP_ENV=staging` | demo + test data |
| production | live store (after approval) | compose on the VPS (`<domain>`, `admin.<domain>`) | real data; seed forbidden; sandbox provider refused at startup |

## 2. Topology (production, single host)
```
Internet → Caddy :443 (TLS via Let's Encrypt, HSTS, gzip/zstd, /media/* static, reverse proxy)
             site <domain>:       storefront + /api/v1 (admin paths → 404)
             site admin.<domain>: /admin*, /api/v1/admin/*, /_next/*, /media/* only; noindex (ADR-016)
             → app :3000 (Next.js standalone + pg-boss, non-root, read-only FS; host gate in proxy.ts)
                 → db :5432 (postgres:18, internal network only, volume pgdata)
           migrate (one-shot, same commit: db:migrate as mg_owner; ops CLIs as mg_app)
           backup (cron: pg_dump hourly/daily/weekly, media archive daily → /backups volume → off-host copy)
```
Host baseline (for the devops task after approval): Ubuntu LTS, SSH keys only, firewall allows 22/80/443, unattended security updates, Docker Engine + compose plugin, non-root deploy user, time sync, 2 vCPU / 4 GB RAM / 80 GB SSD minimum.

## 3. Image and compose rules
- Dockerfile stages: `deps` (`npm ci`), `build` (`next build`), `runtime` (default target; `node:26-bookworm-slim@sha256:…`, `USER 10001`, copies `.next/standalone`, `.next/static`, `public`), and `migrate` (from the same `build` stage: full dependencies, sources and migrations; `USER 10001`; `CMD node --import tsx scripts/db/migrate.ts && node --import tsx scripts/db/grants.ts` (no npm in the image)). Both images are built per commit, tagged by SHA, scanned and deployed by digest (ADR-020). The `migrate` image is never a long-running service; it alone receives `mg_owner` credentials and also runs the ops CLIs. `ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1`. Exec-form `CMD ["node","server.js"]`. Graceful shutdown: SIGTERM → stop pg-boss, finish in-flight requests (≤ 25 s).
- `HEALTHCHECK` → `/api/health/live`; compose `depends_on: db: condition: service_healthy`.
- `.dockerignore`: `.git`, `.env*`, `.data`, `node_modules`, `.next`, `tests/e2e/output`, `docs` (except none needed), `.claude`.
- Media volume: mounted at `MEDIA_ROOT` (`/data/media`) in the app (read-write, `noexec,nosuid,nodev` where the host supports it) and read-only in Caddy. File = `MEDIA_ROOT/<key>`, URL = `/media/<key>`, key `<2 hex>/<assetId>-<width>.<avif|webp|jpg>`. Caddy serves only those extensions (ADR-020).
- DB port never published on the host in staging/production. App reachable only through Caddy.

## 4. Configuration and secrets
- All config via environment variables validated at startup (`src/server/config.ts`); the app exits with the list of missing/invalid keys (never values).
- `.env.example` (committed, placeholder values) documents:
  - app: `APP_ENV`, `APP_ORIGIN`, `ADMIN_ORIGIN`, `DATABASE_URL`, `CURSOR_SECRET`, `TOTP_ENC_KEY` (64 hex = 32 bytes), `LOG_HMAC_KEY`, `PAYMENT_PROVIDER`, `SANDBOX_WEBHOOK_SECRET` (non-production), provider-specific keys (later), `MAIL_TRANSPORT`, `SMTP_URL`, `MAIL_FROM`, `MEDIA_ROOT`, `JOBS_ENABLED`, `LOG_LEVEL`, `TRUSTED_PROXY_CIDRS`;
  - compose: `POSTGRES_PASSWORD`, `MG_OWNER_PASSWORD`, `MG_APP_PASSWORD`, `MG_READONLY_PASSWORD`, `SITE_ADDRESS`, `ADMIN_SITE_ADDRESS`, optional `AGE_RECIPIENT`, image overrides, `BACKUP_TARGET` (later).
  - Removed by ADR-019: `SESSION_SECRET` (no purpose), `PAYMENTS_ALLOW_SANDBOX` (sandbox allowed only by `APP_ENV`).
- Real `.env` files live only on hosts (mode 600, owned by the deploy user) and in GitHub environment secrets for deploy jobs. Never in git, images, logs, or task files. Rotation: on exposure immediately; otherwise yearly; procedure in the runbook.
- DB roles (ADR-015; grants owned by the DBA, schema §15):
  - `mg_owner`: DDL; used only by the `migrate` image and the restore drill.
  - `mg_app`: runtime app, jobs and ops CLIs; DML only; append-only tables `SELECT, INSERT`; no DDL, including on schema `pgboss` if the M0 spike passes (ADR-020).
  - `mg_readonly`: backups and verification.
  - `mg_analytics`: `SELECT` on schema `analytics` only (ADR-021); password `MG_ANALYTICS_PASSWORD`.
- Staff accounts (ADR-018): no seeded staff credentials in any environment. After the first deploy, the owner creates the first Owner from the host shell:
  - `docker compose run --rm -e DATABASE_URL=postgres://mg_app:…@db:5432/maghara -e ADMIN_ORIGIN=<admin origin> migrate node --conditions react-server --import tsx scripts/staff/bootstrap.ts --email <owner email>`
  - This prints a one-time invite link (72 h) to the terminal.
  - Break-glass (lost authenticator and/or password): the same command with `scripts/staff/recover.ts --email <e>` (in place of `bootstrap.ts`) prints a 1 h reset link and revokes all sessions. It is audited.

## 5. CI/CD flow
1. PR → `ci.yml` (testing-strategy §5). Branch protection on `main`: required checks, no direct pushes, linear history.
2. Merge to `main` → full CI + image push to GHCR `ghcr.io/<owner>/maghara:<sha>` + SBOM.
3. Deploy (`deploy.yml`, `workflow_dispatch`, GitHub environment with required reviewer = owner): SSH to host → `docker compose pull` (app **and** migrate digests of the same commit) → `docker compose run --rm migrate` → `docker compose up -d app` → smoke (`/api/health/ready`, home, a PDP, the admin host returning its sign-in page, the storefront host returning 404 for `/admin`) → on failure redeploy the previous app digest (kept in `/srv/maghara/releases`; the schema is backward compatible by expand/contract).
4. Migrations follow expand/contract; destructive migrations need a separate release and DBA + owner approval.
Until a GitHub remote exists (Q-20), the same commands run locally by the owner.

## 6. Backups and recovery
| Item | Method | Schedule / retention |
|---|---|---|
| PostgreSQL | `pg_dump -Fc` from the backup container | hourly (48 h), daily (30 d), weekly (12 w) |
| Media volume | `tar` + zstd | daily (30 d) |
| Off-host copy | rsync/rclone to a target chosen with the owner (Q-16), encrypted with `age` | after each daily backup |
| Verification | `pg_restore --list` after each dump; checksum files | every run |
| Restore drill | `scripts/ops/restore-drill.sh`: restore latest dump into a scratch DB container, run migrations check + smoke queries, report duration. No staff login: the smoke step checks staff row counts and that a wrong-password admin login returns the generic 401 (ADR-018) | before go-live, then monthly |
Proposed objectives: **RPO ≤ 1 h, RTO ≤ 4 h** (owner to confirm). PITR (pgBackRest/WAL-G) is a later upgrade.

## 7. Operations
- Logs: pino JSON → Docker json-file (10 MB × 5 per container); retention 30 days. No PII/secrets (redaction list in `src/server/http/logging.ts`).
- Monitoring at launch: Docker health status, `/api/health/ready` checked by an external free uptime monitor (owner choice), disk usage alert via cron mail. Paid APM/error tracking only with approval.
- Runbooks (documentation-agent, M11): deploy, rollback, restore, rotate secrets, payment incident, disk full, certificate issues.

## 8. Sandbox change request for the owner (Claude Code `.claude/settings.json`)
The core stack installs entirely from `registry.npmjs.org` (Next/SWC, sharp, argon2, PGlite, Turbopack/lightningcss binaries are npm optional packages) and fonts are self-hosted from npm, so **no new network host is required to build and unit/integration-test**. Requested changes, by priority:

| # | Change | Needed for | Risk / mitigation | Priority |
|---|---|---|---|---|
| 1 | `sandbox.network.allowLocalBinding: true` | `next dev`/`next start` on `127.0.0.1:3000`, Playwright E2E + axe with system Google Chrome (`channel: 'chrome'`), Lighthouse CI, real-browser design review | Local services become reachable from sandboxed commands; bind servers to `127.0.0.1` only; never run unauthenticated admin services locally | Required before M0 verification of runtime/E2E |
| 2 | Chrome under Seatbelt may need extra `sandbox` Mach-lookup allowances | launching Chrome from Playwright inside the sandbox | Verify with one probe task first; add only the entries the probe proves necessary | Conditional (probe after #1) |
| 3 | Optional hosts `cdn.playwright.dev:443`, `playwright.download.prss.microsoft.com:443` + write access to `~/Library/Caches/ms-playwright` | local Firefox/WebKit runs | More egress; alternative = run cross-browser only in CI (recommended default) | Optional |
| 4 | Optional host `release-assets.githubusercontent.com:443` | downloading single-binary tools (gitleaks, oasdiff, osv-scanner) locally | Alternative = CI only (recommended default) | Optional |
| 5 | Docker stays owner-run (no change to `excludedCommands`) | full-stack compose, PostgreSQL concurrency suite, ZAP | Mutating Docker commands are a sandbox escape; owner runs `docker compose up` from a terminal | No change |
| 6 | Optional: owner installs a local PostgreSQL 18 (e.g. Homebrew `postgresql@18`) listening on 127.0.0.1 with a dedicated test role | running `npm run test:pg` (concurrency suite) inside the sandbox (requires #1) | Test role without superuser; no production data | Optional |
| 7 | Later: the chosen payment provider's API/sandbox host(s) | provider adapter contract tests | Add exact hostnames only when Q-03 is answered | Later |

Not needed: `nodejs.org` (no native compilation expected), Google Fonts hosts (forbidden by ADR-010), Docker Hub hosts (Docker not used from the sandbox), `telemetry.nextjs.org` (telemetry disabled).
