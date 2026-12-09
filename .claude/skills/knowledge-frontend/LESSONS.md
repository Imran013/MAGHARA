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
