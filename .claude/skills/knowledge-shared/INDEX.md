# Global Lesson Index

Single source of truth for lesson IDs across all `knowledge-*` skills. Maintained by the Skills Engineer per `maghara-lessons-protocol`.

**Next ID: LES-045**

Procedure when adding a lesson: take the Next ID, append the full record to the routed `LESSONS.md` (plus pointers for cross-cutting lessons), add a row below, then increment Next ID. Never reuse or renumber IDs. `Applies to` lists the path globs where the mistake can recur (empty for pure process lessons); `Level` is `critical` or empty. The dispatch hook uses both.

| ID | Title | Area(s) | Task | Primary file | Date | Status | Applies to | Level |
|---|---|---|---|---|---|---|---|---|
| LES-001 | Shell analysis must use one quote grammar, taken from the lexer | security | MG-005 | knowledge-security/LESSONS.md | 2026-12-08 | active | .claude/hooks/** |  |
| LES-002 | Split shell commands into words before removing quotes | security | MG-005 | knowledge-security/LESSONS.md | 2026-12-08 | active | .claude/hooks/** |  |
| LES-003 | PreToolUse hooks fail open on timeout unless `onFailure: "block"` is set | security | MG-005 | knowledge-security/LESSONS.md | 2026-12-08 | active | .claude/settings.json, .claude/hooks/** |  |
| LES-004 | Background subagents report through `SubagentHandback`; SubagentStop must read it and not block them | process | MG-005 | knowledge-shared/LESSONS.md | 2026-12-08 | active | .claude/hooks/** |  |
| LES-005 | Keep a Team Lead guard-path task `in_progress`/`changes_requested` until its edits are finished | process | MG-005 | knowledge-shared/LESSONS.md | 2026-12-08 | active | .claude/hooks/**, .claude/settings.json, CLAUDE.md |  |
| LES-006 | Under the OS sandbox `$TMPDIR` is a scratch path; project paths must never count as scratch | devops, security | MG-005 | knowledge-shared/LESSONS.md (pointer: knowledge-security; knowledge-devops) | 2026-12-08 | active | .claude/hooks/**, scripts/ops/** |  |
| LES-007 | Bash `set -e` does not protect functions called in `||`/`&&`/`if` context or inside `$(...)` | devops, security | MG-021 | knowledge-devops/LESSONS.md (pointer: knowledge-security) | 2026-12-08 | active | scripts/ops/**, docker/** |  |
| LES-008 | Next 16 route handlers: `request.url` carries the server listen host, not the client Host | security, backend | MG-029 | knowledge-security/LESSONS.md (pointer: knowledge-backend) | 2026-12-09 | active | src/app/api/**, src/proxy.ts, src/server/** |  |
| LES-009 | Pooled connection session settings leak into the migrator and abort the advisory-lock wait | database | MG-028 | knowledge-database/LESSONS.md | 2026-12-09 | active | src/db/**, scripts/db/** |  |
| LES-010 | Parallel test files on one shared real-PG database collide on concurrent GRANTs | database | MG-036 | knowledge-database/LESSONS.md | 2026-12-09 | active | tests/integration/**, vitest.config.ts |  |
| LES-011 | Verify scripted edits actually applied before reporting them | process | MG-039 | knowledge-shared/LESSONS.md | 2026-12-09 | active |  |  |
| LES-012 | Next 16.5.1 not-found shell endlessly prefetches rewritten links | frontend | MG-020 | knowledge-frontend/LESSONS.md | 2026-12-09 | active | src/proxy.ts, src/app/**, src/components/layout/** |  |
| LES-013 | Red CI: base-image user collision, exit-1 stubs, unformatted YAML, transitive dev advisory override | devops | MG-050 | knowledge-devops/LESSONS.md | 2026-12-09 | active | Dockerfile, .github/**, package.json, compose*.yaml, docker/** |  |
| LES-014 | Deferred last-row guard trigger must refuse REPEATABLE READ | database | MG-049 | knowledge-database/LESSONS.md | 2026-12-09 | active | src/db/** |  |
| LES-015 | Removing a tool from an image breaks its callers in compose, scripts and docs | devops | MG-054 | knowledge-devops/LESSONS.md | 2026-12-09 | active | Dockerfile, compose*.yaml, docker/** |  |
| LES-016 | Pin and test scanner config against the exact CI scanner version | devops, security | MG-058 | knowledge-devops/LESSONS.md (pointer: knowledge-security) | 2026-12-09 | active | .github/**, .gitleaks.toml |  |
| LES-017 | A self-service password reset must never complete on an emailed token alone | security, backend | MG-057 | knowledge-security/LESSONS.md (pointer: knowledge-backend) | 2026-12-09 | active | src/server/staff/**, src/server/customer/**, scripts/staff/** |  |
| LES-018 | A hook allow rule that overrides an owner prompt must validate the entire command | security, devops | MG-060 | knowledge-security/LESSONS.md (pointers: knowledge-shared; knowledge-devops) | 2026-12-10 | active | .claude/hooks/** |  |
| LES-019 | Multi-realm login hardening: per-realm hash slots, shared failure-spike path, count-based timing tests | security, backend | MG-061 | knowledge-security/LESSONS.md (pointer: knowledge-backend) | 2026-12-10 | active | src/server/staff/**, src/server/customer/**, src/server/ratelimit/**, src/server/shared/** |  |
| LES-020 | Mail to an address with unproven ownership must not carry user-supplied profile fields | security, backend | MG-061 | knowledge-security/LESSONS.md (pointer: knowledge-backend) | 2026-12-10 | active | src/server/customer/** |  |
| LES-021 | Server-rendered credential forms must not submit natively before hydration | frontend, security | MG-073 | knowledge-frontend/LESSONS.md (pointer: knowledge-security) | 2026-12-10 | active | src/components/forms/**, src/components/auth/** |  |
| LES-022 | Module-level cache of a one-time URL-fragment secret must be cleared when the last consumer unmounts | frontend, security | MG-073 | knowledge-frontend/LESSONS.md (pointer: knowledge-security) | 2026-12-10 | active | src/components/auth/** |  |
| LES-023 | A contract enum value backed by an FK reference table must be seeded in the same migration | database | MG-075 | knowledge-database/LESSONS.md | 2026-12-10 | active | src/db/**, src/contracts/** |  |
| LES-024 | Run prettier on drizzle-kit generated migration meta | database, devops | MG-076 | knowledge-database/LESSONS.md (pointer: knowledge-devops) | 2026-12-10 | active | src/db/migrations/** |  |
| LES-025 | A visible UI defect class must be swept across the whole area, not fixed only at the reported symptom | frontend, ux, qa | MG-103 | knowledge-frontend/LESSONS.md (pointer: knowledge-shared) | 2026-12-11 | active | src/components/**, src/app/** | critical |
| LES-026 | Map RESTRICT FK violations by SQLSTATE and compare effective derived values for step-up | backend, database | MG-094 | knowledge-backend/LESSONS.md (pointer: knowledge-shared) | 2026-12-11 | active | src/server/catalog/**, src/server/admin-api/** |  |
| LES-027 | Strict canonical base64url for MACs; forgery tests must mutate a significant character | security | MG-077 | knowledge-security/LESSONS.md | 2026-12-11 | active | src/server/shared/** |  |
| LES-028 | Flex-wrap with a flex-basis for responsive admin top bars | frontend | MG-096 | knowledge-frontend/LESSONS.md | 2026-12-11 | active | src/components/admin/**, src/components/layout/** |  |
| LES-029 | Vitest component project runs only `.test.tsx`; a `.test.ts` under `tests/components` never runs | frontend, qa | MG-098 | knowledge-frontend/LESSONS.md | 2026-12-11 | active | tests/components/**, vitest.config.ts |  |
| LES-030 | A layout switched by viewport must latch while an editor holds unsaved input | frontend | MG-117 | knowledge-frontend/LESSONS.md | 2026-12-15 | active | src/components/admin/catalog/**, src/components/admin/** |  |
| LES-031 | A native dialog with a form inside a parent form nests forms and reloads on submit | frontend | MG-130 | knowledge-frontend/LESSONS.md | 2026-12-15 | active | src/components/admin/catalog/** |  |
| LES-032 | Bodyless POST to a JSON-only route returns 415; send `{}` with a JSON content-type | frontend, backend | MG-130 | knowledge-shared/LESSONS.md (pointers: knowledge-frontend; knowledge-backend) | 2026-12-15 | active | src/components/admin/catalog/*-api.ts, src/app/api/** |  |
| LES-033 | Admin overflow at small widths: CSS override needs doubled class, minmax(0,1fr) grid, relative wrapper for srOnly | frontend | MG-130 | knowledge-frontend/LESSONS.md | 2026-12-15 | active | src/components/admin/**, src/components/layout/** |  |
| LES-034 | A UI pre-warning read of a sliding-expiry session endpoint must not extend the idle timeout | security, frontend | MG-089 | knowledge-security/LESSONS.md (pointer: knowledge-frontend) | 2026-12-10 | active | src/components/admin/SessionGuard*.tsx, src/server/staff/sessions.ts |  |
| LES-035 | Dedupe a provider refund by its provider refund reference, not by the webhook event id | backend | MG-177 | knowledge-backend/LESSONS.md | 2026-12-16 | active | src/server/payments/** |  |
| LES-036 | A refund that overtakes its capture must retry, not be dropped as stale | backend | MG-177 | knowledge-backend/LESSONS.md | 2026-12-16 | active | src/server/payments/** |  |
| LES-037 | An errored payment event must be re-applied under a new event id, not blocked by the stored id | backend | MG-177 | knowledge-backend/LESSONS.md | 2026-12-16 | active | src/server/payments/**, tests/integration/payments/** |  |
| LES-038 | The runtime DB role must not DELETE or TRUNCATE financial evidence tables | database | MG-177 | knowledge-database/LESSONS.md | 2026-12-16 | active | scripts/db/**, src/db/migrations/** |  |
| LES-039 | A runtime role must not INSERT privileged role rows; guard them in the database | database | MG-049 | knowledge-database/LESSONS.md | 2026-12-16 | active | src/db/migrations/**, scripts/db/** |  |
| LES-040 | Status polling must continue until a terminal state when the UI promises an automatic update | frontend | MG-178 | knowledge-frontend/LESSONS.md | 2026-12-16 | active | src/components/**, src/app/**, tests/integration/frontend/** |  |
| LES-041 | A composite product's stock must come from its components through one shared predicate | backend | MG-181 | knowledge-backend/LESSONS.md | 2026-12-16 | active | src/server/catalog/**, src/server/catalog-public/**, tests/integration/catalog-public/** |  |
| LES-042 | Mobile text and controls: let text wrap, use 16px inputs and 44px targets, and test at 200% zoom | frontend | MG-182 | knowledge-frontend/LESSONS.md | 2026-12-16 | active | src/components/**, src/app/**, src/components/layout/** |  |
| LES-043 | Drop an idempotency key once its operation is answered or settled | frontend | MG-185 | knowledge-frontend/LESSONS.md | 2026-12-16 | active | src/components/admin/**, src/components/**/payments/** |  |
| LES-044 | A pending money operation's retry key must live server-side with a re-ask action | backend | MG-185 | knowledge-backend/LESSONS.md | 2026-12-16 | active | src/server/payments/**, tests/integration/payments/** |  |
