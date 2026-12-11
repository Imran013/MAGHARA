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

### LES-025 — A visible UI defect class must be swept across the whole area, not fixed only at the reported symptom
- Tags: [frontend, ux, qa]
- Date: 2026-12-11
- Task: MG-103 (also MG-096, MG-098)
- Component: admin pages and shell (`src/components/admin/Admin.module.css`, `/admin` dashboard)
- Bug: After implementer and QA passed, the owner still found unequal shortcut-card heights on `/admin` (MG-103), underlined role links, misaligned label columns and small-screen overflow (MG-096).
- Root cause: The work was scoped to the reported symptom. No page was rendered in full, and no one checked the output of each tab and state. QA assertions covered only horizontal overflow.
- Incorrect approach: Fixing the named symptom, asserting overflow only, then handing off.
- Verified solution: Make the card `li` a grid and set the card height to 100% with `align-content: start` (MG-103). Add class-level e2e assertions in `tests/e2e/admin/responsive.spec.ts`.
- Prevention (mandatory):
  1. After any UI change, the frontend-engineer renders EVERY page of the affected area (all tabs, dialogs, drawers, empty, loading and error states) at 320, 375, 768, 1024 and 1440 px, views the screenshots before handoff, and lists in the report what was viewed.
  2. A reported defect is a defect CLASS. Sweep the whole area for the same class (unequal card heights, underlined non-links, unaligned label columns, text wrapping) and fix every instance.
  3. A design-consistency pass across sibling pages (same header, container, spacing, card and row patterns) is part of done.
  4. QA views screenshots of every page, not only overflow assertions, and adds class-level assertions (equal heights in a row, no text-decoration on rows).
  5. The Team Lead puts "full sweep + screenshots" in the acceptance criteria of every UI task.
- Regression test: `tests/e2e/admin/responsive.spec.ts`
- Files: `src/components/admin/Admin.module.css`, `src/app/admin/(shell)/page.tsx`
- Verified by: qa-engineer (MG-103, MG-096)

### LES-028 — Flex-wrap with a flex-basis for responsive admin top bars
- Tags: [frontend]
- Date: 2026-12-11
- Task: MG-096
- Component: admin top bar (`src/components/layout/AdminShell.module.css`)
- Bug: At 320 px the admin top bar overflowed by 2 px and the breadcrumb collapsed to zero width.
- Root cause: `min-width: 0` on a `flex: 1` sibling let the item shrink to nothing, which hid the overflow instead of wrapping.
- Incorrect approach: Relying on `min-width: 0` alone.
- Verified solution: Allow the bar to wrap (`flex-wrap: wrap`) and give the flexible item a basis (`flex: 1 1 8rem`).
- Prevention: Let responsive bars wrap, give the flexible item a flex-basis, and assert `scrollWidth <= clientWidth` at 320 px.
- Regression test: `tests/e2e/admin/responsive.spec.ts`
- Files: `src/components/layout/AdminShell.module.css`
- Verified by: qa-engineer (MG-096)

### LES-029 — Vitest component project runs only `.test.tsx`; a `.test.ts` under `tests/components` never runs
- Tags: [frontend, qa]
- Date: 2026-12-11
- Task: MG-098
- Component: test configuration (`vitest.config.ts`)
- Bug: A component test file written as `.test.ts` under `tests/components/` was never executed, so it passed silently.
- Root cause: The `components` project includes only `src/**/*.test.tsx` and `tests/components/**/*.test.tsx`. The `unit` project includes only `src/**/*.test.ts` and `tests/integration/**/*.test.ts`. A `.test.ts` under `tests/components/` matches neither.
- Incorrect approach: Assuming any test file in a directory runs.
- Prevention: Name component tests `.test.tsx`. After adding a test file, check that it appears in the Vitest run output.
- Regression test: not recorded in the MG-098 task file.
- Files: `vitest.config.ts`
- Verified by: qa-engineer (MG-098 verified_by)
