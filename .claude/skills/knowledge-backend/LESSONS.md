# Lessons: backend

Scope: API endpoints, server logic, validation, authentication flows in code, integrations, background jobs.
Format and rules: see `maghara-lessons-protocol` (record format, routing, verification requirement). IDs are global; take the next ID from `.claude/skills/knowledge-shared/INDEX.md` and add the entry there too.
Cross-cutting lessons are stored in `knowledge-shared`; this file then holds a one-line pointer: `- LES-NNN — <title> (see knowledge-shared)`.
Entries are appended in ascending ID order. Obsolete entries are marked `Status: superseded by LES-NNN` rather than deleted silently.

## Lessons

- LES-008 — Next 16 route handlers: `request.url` carries the server listen host, not the client Host; gate on the `Host` header (full entry: knowledge-security)
- LES-017 — A self-service password reset must never complete on an emailed token alone; refuse without an enrolled second factor and re-check at confirm time (full entry: knowledge-security)
- LES-019 — Multi-realm login hardening: per-realm argon2 slot pools, spike counter in the shared failure path, count-based timing tests (full entry: knowledge-security)
- LES-020 — Mail to an address with unproven ownership must not carry user-supplied profile fields (full entry: knowledge-security)

### LES-026 — Map RESTRICT FK violations by SQLSTATE and compare effective derived values for step-up
- Tags: [backend]
- Date: 2026-12-10
- Task: MG-094
- Component: catalog delete and conditional step-up (`src/server/catalog/shared/errors.ts`, catalog admin API)
- Bug: Deleting a row referenced through a RESTRICT foreign key failed with a raw database error instead of a clean "in use" response.
- Root cause: The RESTRICT violation code differs by engine: SQLSTATE 23001 (restrict_violation, PGlite) versus 23503 (foreign_key_violation, PG). A check on one code misses the other.
- Incorrect approach: Matching only 23503. Also, step-up was decided from the touched flags, not from the effective values after the change.
- Verified solution: `errors.ts` treats both 23503 and 23001 as "referenced" and maps them to 409 in-use. Step-up compares the effective derived values (view output) before and after the change.
- Prevention: Match both restrict codes wherever a RESTRICT FK is mapped. Decide step-up on effective derived values (for example a flag inherited from an ancestor, or a reparent that enables sales), not only on the fields the request touched. Test the reparent and ancestor-clear cases.
- Regression test: not named in the MG-094 task file; add the path when the Team Lead confirms it.
- Files: `src/server/catalog/shared/errors.ts`
- Verified by: code-reviewer PASS (MG-094, 2026-12-10). The security-engineer MEDIUM-1 (reparent bypassed step-up) was returned as changes_requested; the final pass is not yet in the task log.

### LES-032 (pointer) — A bodyless POST to a JSON-only route returns 415; send `{}` with a JSON content-type
Full entry: `knowledge-shared/LESSONS.md`. Tags: [backend, frontend]. A JSON-only route rejects a POST with no body and no content type with 415; the client must send `{}` with `application/json`.
