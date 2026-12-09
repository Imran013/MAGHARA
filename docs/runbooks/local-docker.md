# Runbook: local Docker (database, full stack, backup and restore drill)

Audience: the project owner on a machine with Docker Desktop (compose v2). Agents cannot run Docker from the sandbox, so every command below is run by you in a normal terminal, from the repository root. Design: ADR-012, `docs/architecture/deployment-strategy.md`, `docs/architecture/database/backup-recovery.md`.

## 0. One-time setup: the `.env` file

`.env` holds passwords and secrets. It is git-ignored; never commit it, paste it into chat, or put it in an image.

```bash
cp .env.example .env              # non-secret keys and documented placeholders (owned by the backend task)
(umask 077; scripts/ops/gen-secrets.sh >> .env)    # appends fresh random secrets; nothing is printed or stored elsewhere
chmod 600 .env
```

Then open `.env`, remove duplicate placeholder lines for the keys just generated, and set the non-secret values. Keys read by the compose files:

| Key | Used by | Notes |
|---|---|---|
| `POSTGRES_PASSWORD` | db | superuser; only used inside the container and for the bootstrap |
| `MG_OWNER_PASSWORD` | db, migrate | role `mg_owner` (DDL, migrations only) |
| `MG_APP_PASSWORD` | db, app | role `mg_app` (runtime DML) |
| `MG_READONLY_PASSWORD` | db, backup | role `mg_readonly` (SELECT, dumps) |
| `MG_ANALYTICS_PASSWORD` | db | role `mg_analytics` (ADR-021, schema `analytics` only; empty keeps the role NOLOGIN in dev) |
| `CURSOR_SECRET`, `TOTP_ENC_KEY` (64 hex), `LOG_HMAC_KEY` | app | losing `TOTP_ENC_KEY` makes staff TOTP secrets unreadable; back it up separately. `TOTP_KEY_ID` (1-32767, default 1) changes only with a key rotation |
| `APP_ORIGIN` | app | `https://localhost` for the local stack |
| `SITE_ADDRESS`, `ADMIN_SITE_ADDRESS` | caddy | defaults `localhost` and `admin.localhost`; production uses the real domain and `admin.<domain>` |
| `APP_ORIGIN`, `ADMIN_ORIGIN` | app | both required, different hosts, https (ADR-016), e.g. `https://localhost` and `https://admin.localhost` |
| `PAYMENT_PROVIDER`, `SANDBOX_WEBHOOK_SECRET`, `MAIL_TRANSPORT`, `SMTP_URL`, `MAIL_FROM`, `JOBS_ENABLED`, `LOG_LEVEL`, `TRUSTED_PROXY_CIDRS` | app | defaults are safe for local use |
| `AGE_RECIPIENT` | backup | optional age public key; enables encrypted daily dumps |
| `POSTGRES_DB`, `DEV_DB_PORT`, `POSTGRES_IMAGE`, `APP_IMAGE`, `MIGRATE_IMAGE`, `CADDY_IMAGE`, `BACKUP_IMAGE`, `GIT_SHA` | compose | optional overrides |

Passwords must be hex or alphanumeric (they are embedded in connection URLs); `gen-secrets.sh` produces hex.

## 1. Development database only (PostgreSQL 18 on 127.0.0.1)

```bash
docker compose -f compose.dev.yaml up -d
docker compose -f compose.dev.yaml ps              # wait for "healthy"
docker compose -f compose.dev.yaml logs -f db      # Ctrl-C to stop following
docker compose -f compose.dev.yaml down            # stop, keep data
docker compose -f compose.dev.yaml down -v         # stop and DELETE the dev data
```

Connection (host side): `postgres://mg_app:<MG_APP_PASSWORD>@127.0.0.1:5432/maghara` (migrations use `mg_owner`). The three roles are created on the first start only (empty data volume). After changing a role password in `.env`, either `down -v` and start again, or re-run the bootstrap against the live server:

```bash
docker compose -f compose.dev.yaml exec -T db bash /docker-entrypoint-initdb.d/01-roles.sh
```

## 2. Full production-like stack (caddy, app, postgres, backup)

```bash
docker compose up -d --build          # builds app, migrate and backup images, starts everything
docker compose ps                     # db, app, caddy, backup should become healthy; migrate shows "exited (0)"
docker compose logs -f app            # JSON logs
```

Start order is enforced: `db` healthy, then the one-shot `migrate` job (as `mg_owner`) must exit 0, then `app`, then `caddy`. Open `https://localhost` (the browser warns about Caddy's local certificate; trust it or proceed for local use). The database port is not published in this stack; the app is reachable only through Caddy.

Stop and clean up:

```bash
docker compose down                   # keep volumes (pgdata, media, backups)
docker compose down -v                # DELETES the database, media and backups of this stack
```

Migrations manually (for example after pulling new code): `docker compose run --rm migrate`.

**Base images are pinned by tag only right now (PENDING).** Digests could not be resolved from the agent sandbox. Before the first release, run on your machine `scripts/ops/pin-digests.sh --write`, review `git diff`, and commit it; it rewrites the defaults in `Dockerfile`, `docker/backup/Dockerfile`, `compose.yaml` and `compose.dev.yaml`. Also set the GitHub repository variable `CI_POSTGRES_IMAGE` to the printed `POSTGRES_IMAGE` value so CI uses the same digest. Every image reference can be overridden in `.env` (`NODE_IMAGE`, `POSTGRES_IMAGE`, `CADDY_IMAGE`, `APP_IMAGE`, ...). `.github/dependabot.yml` then proposes updates with a 7-day cooldown.

## 3. Backups

The `backup` service takes a dump right after it starts, then hourly at :00, plus a media archive and a daily dump at 03:00 UTC (weekly copy on Sundays). Retention: 48 h hourly, 30 d daily, 12 w weekly. Files live in the `backups` volume with `.sha256` and `.counts.json` companions.

```bash
docker compose logs backup | tail -n 20                       # look for "dump ok"
docker compose exec backup ls -l /backups/hourly /backups/daily
docker compose exec backup /opt/backup/healthcheck.sh && echo healthy   # newest dump younger than 70 min
```

Copy a dump to the host (for the drill):

```bash
mkdir -p -m 700 ~/maghara-drill/hourly && docker compose cp backup:/backups/hourly/. ~/maghara-drill/hourly/
ls -lt ~/maghara-drill/hourly | head
```

Keep dumps and age keys OUTSIDE the repository (for example under `~/maghara-drill/`); ignore files are only a second line of defence. Files in the backup volume are mode 600.

Encrypted copies: when `AGE_RECIPIENT` is set, every hourly and daily dump also gets an encrypted `*.age` copy. Generate a key pair on a trusted machine (`age-keygen -o age-key.txt`), put only the printed public key (`age1...`) into `AGE_RECIPIENT` in `.env`, keep `age-key.txt` offline. Without the private key an encrypted dump cannot be restored.

Off-host copy: not configured (`OFFSITE_ENABLED=false`). Only `*.age` files are ever passed to the hook, and `OFFSITE_ENABLED=true` without `AGE_RECIPIENT` makes the backup job fail instead of shipping plaintext. `docker/backup/offsite-hook.sh` is a placeholder that logs a warning; the target is an owner decision (Q-16). Until then backups only protect against logical errors, not loss of the host.

## 4. Restore drill (before go-live, then monthly)

Restores a dump into a throwaway PostgreSQL 18 container (no published ports, memory-backed data), verifies it, prints timings, and destroys everything. It never touches the running database.

```bash
scripts/ops/restore-drill.sh ~/maghara-drill/hourly/maghara-<timestamp>.dump
# encrypted dump (the key stays outside the repository):
AGE_IDENTITY=~/maghara-drill/age-key.txt scripts/ops/restore-drill.sh ~/maghara-drill/hourly/maghara-<timestamp>.dump.age
# optionally assert the migration count: --expected-migrations <N>
```

Pass criteria: the script ends with `DRILL PASSED`. It prints the restore duration (input for the 4 h RTO) and the dump age (input for the 1 h RPO). Record the date, dump name, durations and outcome in the drill log. The script re-applies `scripts/db/grants.sql` (also available as `npm run db:grants`) and runs `scripts/db/verify-restore.sql` when present (otherwise generic checks only). Never restore production dumps on a developer machine (backup-recovery.md section 7); locally use dumps of demo data.

## 5. Rotating a secret

1. Generate a new value (`head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'`), replace it in `.env`.
2. Database role password: re-run the bootstrap (section 1 command, or `docker compose exec -T db bash /docker-entrypoint-initdb.d/01-roles.sh`), then `docker compose up -d app backup`.
3. `CURSOR_SECRET`: `docker compose up -d app` (cursors signed with the old value become invalid). `TOTP_ENC_KEY` needs a re-encryption task first; do not just replace it.

## 6. CI and releases (when a GitHub remote exists, Q-20)

- `.github/workflows/ci.yml` runs on every pull request and on `main`; make the single job `CI passed` the required check for `main` (branch protection, no direct pushes).
- One-time repository settings for deploys: create the `production` environment, restrict its deployment branches to `main`, and add yourself as a required reviewer. `deploy.yml` additionally runs only from `main` and refuses to publish a commit whose `CI passed` check did not succeed.
- Backup self-test (no Docker needed): `bash docker/backup/test-failure.sh` proves a failed dump never updates the success marker.
- `.github/workflows/deploy.yml` is manual (`Run workflow`). It publishes `ghcr.io/<owner>/<repo>:<sha>` and `-migrate:<sha>` and then waits for approval of the `production` environment. Deploying to a server needs placeholders that do not exist yet: environment variables `DEPLOY_ENABLED`, `DEPLOY_HOST`, `DEPLOY_USER`, and secrets `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`. Until they are set, the workflow only publishes images.
- On the host, `scripts/ops/deploy.sh` pulls by digest, runs migrations, starts the stack, smoke-tests `/api/health/ready` and `/`, and redeploys the previous digests on failure (schema changes are expand/contract, so the previous image still works).
- Secret scanning uses gitleaks; if the repository lives in a GitHub organisation, the action needs a `GITLEAKS_LICENSE` secret.

## Notes (MG-030)

- `compose.yaml` sets `APP_ENV: production` literally (EX-01). The full stack is therefore production-shaped: it refuses the sandbox payment provider and file mail. For day-to-day development use `compose.dev.yaml` (database only) plus `npm run dev`.
- Caddy has the fixed address `172.28.0.10` on the `edge` network; the app trusts `X-Forwarded-*` only from `172.28.0.10/32`.
- `npm run test:pg` starts a throwaway PostgreSQL 18 container, bootstraps roles, migrates and runs the whole suite against it (needs Docker; destroys the container afterwards).
- Media is served only for keys matching the ADR-020 layout with `avif`, `webp` or `jpg`; everything else under `/media/` is a 404.
