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
