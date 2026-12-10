# Lessons: frontend

Scope: UI components, client state, routing, styling, responsive layout, client-side accessibility and performance.
Format and rules: see `maghara-lessons-protocol` (record format, routing, verification requirement). IDs are global; take the next ID from `.claude/skills/knowledge-shared/INDEX.md` and add the entry there too.
Cross-cutting lessons are stored in `knowledge-shared`; this file then holds a one-line pointer: `- LES-NNN — <title> (see knowledge-shared)`.
Entries are appended in ascending ID order. Obsolete entries are marked `Status: superseded by LES-NNN` rather than deleted silently.

## Lessons

### LES-012 — Next 16.5.1 not-found shell endlessly prefetches rewritten links
- Date: 2026-12-09
- Task: MG-020
- Component: not-found tree (StorefrontShell, SiteHeader, SiteFooter), proxy/next-intl rewrites
- Bug: any 404 (az/en) fired about 1,000 RSC prefetch requests per second.
- Root cause: Next 16.5.1 renders the not-found page as a client-side `__next_error__` shell, which keeps re-prefetching links rewritten by the proxy/next-intl.
- Incorrect approach: checking with curl; it cannot see client-side prefetch loops.
- Verified solution: `prefetch={false}` on chrome links in the not-found tree (prop passed through StorefrontShell/SiteHeader/SiteFooter). 404 went from 2,944/3,062 requests to 18 in 3 s.
- Prevention: give every 404/error page a browser request-count check that runs after build (otherwise it skips silently); stop dev servers by port, not `pkill -f`; re-test on every Next upgrade (error.tsx may recur).
- Regression test: tests/integration/frontend/not-found-prefetch.test.ts (Chrome CDP request count < 30 in 3 s; mutation-checked)
- Files: src/components/layout/{StorefrontShell,SiteHeader,SiteFooter}.tsx, src/app/[locale]/not-found.tsx
- Verified by: security-engineer

### LES-021 — Server-rendered credential forms must not submit natively before hydration
- Date: 2026-12-10
- Task: MG-073
- Component: auth forms (login, register, reset, verify)
- Bug: A form rendered on the server can be submitted by the browser before React hydrates, as a native GET that puts email and password in the URL (history, logs, Referer).
- Root cause: A `<form>` without `method` defaults to GET and has no onSubmit handler until hydration.
- Incorrect approach: Relying on the JS `onSubmit` handler alone.
- Verified solution: Every credential form sets `method="post"`, and the submit button is disabled until the component has hydrated.
- Prevention: Any form that carries a secret gets an explicit `method="post"` and a hydration-gated submit. Add a test that asserts both for each such form.
- Regression test: tests/integration/frontend/auth-forms.test.ts
- Files: `src/components/auth/`, `src/components/forms/`
- Verified by: security-engineer, qa-engineer (MG-073)

### LES-022 — Module-level cache of a one-time URL-fragment secret must be cleared when the last consumer unmounts
- Date: 2026-12-10
- Task: MG-073
- Component: auth token handoff from URL fragment (verify and reset links)
- Bug: A token read from the URL fragment and cached at module level stayed in memory after the page was left, and could be reused by a later mount.
- Root cause: Module state outlives component lifetime; nothing cleared it.
- Incorrect approach: Clearing only on successful submit.
- Verified solution: Reference-count consumers and clear the cache when the last one unmounts. The clear is deferred one tick so React Strict Mode's simulated unmount/remount does not lose the token.
- Prevention: A cached one-time secret has an explicit lifetime tied to its consumers; never clear synchronously in an effect cleanup under Strict Mode.
- Regression test: tests/integration/frontend/auth-forms.test.ts
- Files: `src/components/auth/`
- Verified by: security-engineer, qa-engineer (MG-073)
