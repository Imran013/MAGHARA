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
