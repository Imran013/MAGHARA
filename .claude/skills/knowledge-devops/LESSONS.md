# Lessons: DevOps

Scope: containers, CI/CD, build, deployment, environment configuration, observability, infrastructure.
Format and rules: see `maghara-lessons-protocol` (record format, routing, verification requirement). IDs are global; take the next ID from `.claude/skills/knowledge-shared/INDEX.md` and add the entry there too.
Cross-cutting lessons are stored in `knowledge-shared`; this file then holds a one-line pointer: `- LES-NNN — <title> (see knowledge-shared)`.
Entries are appended in ascending ID order. Obsolete entries are marked `Status: superseded by LES-NNN` rather than deleted silently.

## Lessons

- LES-006 — Under the OS sandbox `$TMPDIR` is a scratch path; project paths must never count as scratch (see knowledge-shared)

### LES-007 — Bash `set -e` does not protect functions called in `||`/`&&`/`if` context or inside `$(...)`
- Date: 2026-12-08
- Task: MG-021
- Component: `docker/backup/entrypoint.sh` (backup scheduler: `run_hourly`, `run_daily`, offsite shipping)
- Bug: A failed `pg_dump` (or an empty dump) was recorded as a successful backup: the `.last_success` marker was written and the health check stayed green. Reproduced by the verifier.
- Root cause: The functions run under `if`, `||` or `$(...)`. In those contexts Bash ignores `errexit` for the whole function body, so a failing command in the middle does not stop the chain, and the final marker write ran anyway.
- Incorrect approach: Relying on `set -e` (or `set -euo pipefail`) at the top of the script to abort the function chain on the first failure.
- Verified solution: `set -uo pipefail` without relying on `-e`. Every step is checked explicitly (`cmd || return 1`), the dump is validated (`pg_restore --list`, non-empty, sha256, size delta), and the success marker is written only after the whole chain succeeded. `offsite` refuses a file that is not `.age`-encrypted. A header comment in the script states the rule.
- Prevention: For any Bash function that may be called in `if`/`||`/`&&`/`$(...)` context, do not depend on `set -e`; check each command's status explicitly and write success markers or health state last. Verify such scripts with failure-injection stubs (a stub that exits 1) and a mutation run that removes each explicit check and must turn the test red.
- Regression test: `docker/backup/test-failure.sh::failed pg_dump returns non-zero`, `::failed pg_dump leaves no success marker`, `::empty dump rejected`, `::offsite refuses non-.age file` (15 cases in total; stubs shadow pg_dump, pg_restore, psql, age and zstd via PATH)
- Files: `docker/backup/entrypoint.sh`, `docker/backup/test-failure.sh`
- Verified by: security-engineer (15/15 pass; mutation runs fail as expected)

### LES-013 — Red CI on main: base-image user collision, exit-1 stubs, unformatted YAML, transitive dev advisory
- Date: 2026-12-09
- Task: MG-050
- Component: `docker/backup/Dockerfile`, compose `user:`, `api:check` script, `.github/**` YAML, `package.json` overrides
- Bug: CI on main was red from four independent causes.
- Root cause: (1) Debian-based images already ship a system user/group `backup` (uid 34), so `groupadd backup` failed with exit 9 at build. (2) The M0 stub `api:check` exited 1 inside a required CI job. (3) Prettier was not run on a hand-edited YAML file. (4) GHSA-67mh-4wv8-2f99: esbuild 0.18.20 pulled in by drizzle-kit via `@esbuild-kit/core-utils`.
- Incorrect approach: Creating a service user with a name the base image may already define; shipping a failing stub as a required check; committing without `format:check`; using `$esbuild` or an OSV ignore for a transitive-only advisory.
- Verified solution: (1) Dedicated user/group `mgbackup` uid/gid 10001, referenced numerically in compose `user:`. (2) Stub prints a skip notice and exits 0 until implemented. (3) Ran Prettier on the file. (4) Nested npm `overrides` scoped to `@esbuild-kit/core-utils` with a literal esbuild version (not `$esbuild`, since esbuild is not a direct dependency), applied after confirming the parent is unused at runtime. The lock diff only removed nested copies, and integrity matches the registry.
- Prevention: `docker build` every touched Dockerfile locally; run `npm run format:check` before commit; no exit-1 stubs in required CI jobs; prefer a scoped override over an OSV ignore. Revisit the exact pin whenever esbuild is bumped, because Dependabot does not bump `overrides`.
- Regression test: CI itself (docker build, `format:check`, `api:check`, `npm audit` jobs)
- Files: `docker/backup/Dockerfile`, `package.json`, `package-lock.json`, `.github/workflows/ci.yml`
- Verified by: security-engineer

### LES-015 — Removing a tool from an image breaks its callers in compose, scripts and docs
- Date: 2026-12-09
- Task: MG-054
- Component: `Dockerfile` (runtime + migrate stages), `compose.yaml` migrate service, deploy script, runbooks/ADRs
- Bug: To clear image CVEs, npm/npx/corepack and drizzle-kit were removed from the runtime and migrate images. The compose `migrate` `command` and documented `docker compose run migrate npm run staff:*` examples still invoked npm, which would break `deploy.sh` and the local stack. Several comments/ADRs still described npm in migrate.
- Root cause: The tool was removed in the Dockerfile only; its callers (compose command, ops script, runbooks, ADRs, Dockerfile comments) were not searched. CLI scripts also need env vars (`ADMIN_ORIGIN`) that the compose service does not define, so examples lacked them.
- Incorrect approach: Treating the image change as self-contained and relying on the scan result (Trivy exit 0) as proof the image still works.
- Verified solution: Compose command and docs switched to direct `node` invocations; documented `docker compose run` examples pass CLI-only env explicitly with `-e ADMIN_ORIGIN=...`; verified with a real `docker compose run migrate` against a dev DB (migrations 0000-0003 + grants applied, bootstrap script created an invite).
- Prevention: Before removing a tool from an image, grep compose files, `scripts/ops`, runbooks, ADRs and Dockerfile comments for every invocation or description of it (including comments describing CMD). Any env var a CLI needs that its compose service lacks goes in the example as `-e`. Always finish with a real `docker compose run` against a dev DB, not only an image scan.
- Regression test: none automated; manual `docker compose run --rm migrate` against a dev DB (see MG-054 Log)
- Files: `Dockerfile`, `compose.yaml`, `docs/architecture/deployment-strategy.md`, `docs/architecture/adr/ADR-018-staff-account-lifecycle.md`
- Verified by: security-engineer

### LES-016 — Pin and test scanner config against the exact CI scanner version
- Date: 2026-12-09
- Task: MG-058
- Component: `.gitleaks.toml`, gitleaks step in `.github/workflows/ci.yml`
- Bug: The CI secret-scan job stayed red after an allowlist was added to `.gitleaks.toml`, although the config passed a local scan.
- Root cause: gitleaks-action v3 silently defaults to gitleaks 8.24.3 when `GITLEAKS_VERSION` is unset. That version ignores the `[[allowlists]]` table; it only honours `[allowlist]`. The config was tested only with a newer local binary (8.30.1).
- Incorrect approach: Validating the config with whatever gitleaks version was installed locally, and treating one passing scan as proof that the allowlist was both effective and narrow.
- Verified solution: Use `[allowlist]` (understood by both versions), pin `GITLEAKS_VERSION` (8.30.1) in the CI step, and run the CI-mode scan with the exact CI version (also 8.24.3, by image digest). Prove scope with a defaults-only control scan that flags exactly the one expected finding and with a planted fake key that does not contain `EXAMPLE`, which must still be caught.
- Prevention: Pin the version of every scanner/linter in CI and test its config with that exact version (by digest), never the local one. After adding an allowlist, run a negative control (a realistic planted secret must still fail) so the allowlist is proven narrow. Do not rely on a key containing `EXAMPLE` as the control, because default rules skip it.
- Regression test: CI `gitleaks` job (pinned version) plus the negative-control scan recorded in the MG-058 Log
- Files: `.gitleaks.toml`, `.github/workflows/ci.yml`
- Verified by: security-engineer

### LES-018 (pointer) — A hook allow rule that overrides an owner prompt must validate the entire command
Full entry: `knowledge-security/LESSONS.md`. Applies to `git push` and `rm` auto-allow in the hook: whole-command validation and effective git config.

### LES-024 (pointer) — Run prettier on drizzle-kit generated migration meta
Full entry: `knowledge-database/LESSONS.md`. Run `npx prettier --write src/db/migrations/meta` after every `drizzle-kit generate` or CI format check fails.
