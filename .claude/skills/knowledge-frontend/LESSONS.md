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

### LES-030 — A layout switched by viewport must latch while an editor holds unsaved input
- Date: 2026-12-15
- Task: MG-117
- Component: admin attribute workspace (inline table vs drawer editor chosen via matchMedia)
- Stage: implementation
- Bug: Resizing the viewport while an editor held typed input remounted the editor and dropped the input. Clicking another inline row or "new" with a dirty form silently discarded it.
- Root cause: The layout was recomputed on every viewport change and remounted the editor subtree. The inline row switch had no unsaved-changes guard.
- Incorrect approach: Recomputing the layout from matchMedia on each change. A read-only component test did not cover the editing path.
- Verified solution: Latch the layout while an editor is open (switch only when no editor is open). Guard inline row switch and "new" with an unsaved-changes check.
- Prevention: A breakpoint-driven layout that wraps a stateful editor must not remount it on resize while it holds state. Guard any navigation away from dirty input and cover it with an e2e case.
- Regression test: e2e unsaved-input guard case in `tests/e2e/admin/**` added in MG-117 (e2e 30 pass, 3 skip; vitest 27 pass)
- Files: `src/components/admin/catalog/AttributesWorkspace.tsx`
- Verified by: qa-engineer (MG-117, re-review after fix)

### LES-031 — A native dialog with a form inside a parent form nests forms and reloads on submit
- Date: 2026-12-15
- Task: MG-130
- Component: product editor dialogs (variant dialog, media upload dialog) rendered inside the editor form
- Stage: implementation
- Bug: Submitting a dialog form inside the product editor reloaded the page through a native GET.
- Root cause: The dialog, with its own `<form>`, was rendered inside the editor's `<form>`. HTML does not allow nested forms, so the inner submit fell through to the outer form's native GET.
- Incorrect approach: Unit tests did not catch it because they do not perform a native submit. Only a real-browser run showed the reload.
- Verified solution: Portal dialogs to `document.body` (`Detached` component) and stop synthetic submit events from bubbling to the parent form. Focus return is kept after the portal.
- Prevention: Never render a `<form>` inside another `<form>`. Portal any dialog that contains a form. Assert in a real-browser e2e that submit does not reload and the URL is unchanged.
- Regression test: `tests/e2e/admin-products.spec.ts` (12/12 green at 5 widths in the Team Lead run for MG-134)
- Files: `src/components/admin/catalog/Detached.tsx`, `src/components/admin/catalog/VariantsSection.tsx`, `src/components/admin/catalog/MediaSection.tsx`
- Verified by: team-lead (MG-130 follow-up; e2e evidence supplied for MG-134, not an independent QA report)
- See also: LES-021 (native GET submit of credential forms before hydration)

### LES-033 — Admin overflow at small widths: CSS override specificity, implicit grid columns, and an unpositioned srOnly child
- Date: 2026-12-15
- Task: MG-130
- Component: admin product pages (tables, grids, visually hidden labels)
- Stage: implementation
- Bug: Admin pages overflowed horizontally at 320 to 1440 px. Three separate causes were found and fixed.
- Root cause: (a) A CSS module rule loaded later with the same single class overrode the intended single-class override. (b) A grid with implicit `auto` columns sized its tracks from content min-width. (c) An absolutely positioned visually hidden span inside an `overflow: auto` wrapper that was not `position: relative` escaped the wrapper and widened the whole page.
- Incorrect approach: Overriding with the same single-class selector. Relying on `overflow: auto` to contain absolutely positioned children.
- Verified solution: (a) Double the class selector for the override. (b) Use `grid-template-columns: minmax(0, 1fr)`. (c) Make the overflow wrapper `position: relative`.
- Prevention: Check cascade order before overriding a CSS module rule and raise specificity instead of repeating the class. Use `minmax(0, 1fr)` for flexible grid tracks. Make an overflow container `position: relative` when it holds absolutely positioned children. Check `scrollWidth <= clientWidth` at 320, 375, 768, 1024 and 1440 px. See also LES-028.
- Regression test: `tests/e2e/admin-products.spec.ts` (12/12 green at 5 widths in the Team Lead run for MG-134)
- Files: `src/components/admin/Admin.module.css`, `src/components/admin/catalog/Products.module.css`
- Verified by: team-lead (MG-130 follow-up; e2e evidence supplied for MG-134, not an independent QA report)

### LES-032 (pointer) — A bodyless POST to a JSON-only route returns 415; send `{}` with a JSON content-type
Full entry: `knowledge-shared/LESSONS.md`. Tags: [frontend, backend]. Action helpers that POST without a body must send `{}` with `Content-Type: application/json`.

### LES-034 (pointer) — A UI pre-warning read of a sliding-expiry session endpoint must not extend the idle timeout
Full entry: `knowledge-security/LESSONS.md`. Tags: [security, frontend]. Client reads that slide a server session must run only on explicit user action, never on a warning or timer phase.

### LES-040 — Status polling must continue until a terminal state when the UI promises an automatic update
- Date: 2026-12-16
- Task: MG-178
- Component: order confirmation status polling (client)
- Stage: implementation
- Bug: Status polling stopped after a fixed number of reads while the copy said the page updates automatically, so a late status never appeared.
- Root cause: The poll had a fixed read budget and no terminal-state check.
- Incorrect approach: Capping polling at a fixed count to limit requests.
- Verified solution: Keep polling at a slow interval until the status reaches a terminal state.
- Prevention: If the UI promises automatic updates, poll until a terminal state at a slow interval; never stop on a read count alone.
- Regression test: tests/integration/frontend/confirmation-polling.test.ts (npm test 1958 passed)
- Files: tests/integration/frontend/confirmation-polling.test.ts
- Verified by: qa-engineer (MG-178 verified_fix)

### LES-042 — Mobile text and controls: let text wrap, use 16px inputs and 44px targets, and test at 200% zoom
- Date: 2026-12-16
- Task: MG-182
- Component: storefront header, footer, toolbars, forms and breadcrumbs
- Stage: implementation
- Bug: Product names were hidden by ellipsis on narrow phones; at 200% zoom the header, footer and toolbars overflowed; inputs under 16px made iOS zoom on focus; some targets were under 44px; a breadcrumb separator wrapped alone and the letter-spaced wordmark read as split letters.
- Root cause: Single-line truncation and fixed sizes that do not scale with text, plus inputs below 16px.
- Incorrect approach: Hiding overflow with ellipsis and fixed offsets; checking only at 100% zoom.
- Verified solution: Let names wrap; use wrapping flex or grid with minimum widths relative to text; 16px inputs and 44px minimum target height; bind the breadcrumb separator to its item; one accessible name for the wordmark; hide the skip link with a transform.
- Prevention: Check text at 200% zoom and 320 to 375 px on WebKit, with 16px inputs and 44px targets, before handoff.
- Regression test: mobile probe at 320, 375 and 200% zoom (no regression path recorded in the MG-182 log; add one before relying on this)
- Files: MG-182 changed storefront components
- Verified by: qa-engineer (MG-182 verified_fix, mobile probe)

### LES-043 — Drop an idempotency key once its operation is answered or settled
- Date: 2026-12-16
- Task: MG-185
- Component: client refund request (idempotency key handling)
- Stage: implementation
- Bug: After an operation was already settled, the client kept its idempotency key, so the next identical refund replayed the old result and moved no money.
- Root cause: The key was retained after the server had answered, so a new request reused it.
- Incorrect approach: Keeping the key for the lifetime of the screen.
- Verified solution: Drop the key once the result is answered or visible; keep it only for retries that got no response.
- Prevention: Scope an idempotency key to retries of one unanswered request; clear it on any answered or settled result.
- Regression test: payments vitest and e2e (MG-185 verified_fix)
- Files: MG-185 changed payments client code
- Verified by: qa-engineer (MG-185 verified_fix)

### LES-045 — A fixed element id in a shared component duplicates when several instances render on one page
- Tags: [frontend, qa]
- Date: 2026-12-17
- Task: MG-187
- Component: shared ErrorSummary (summary heading element id)
- Stage: implementation
- Bug: Several ErrorSummary instances on one page shared the id "summary-title", so later summaries were labelled by the first heading.
- Root cause: The heading id was a constant in a shared component, not unique per instance.
- Incorrect approach: Hard-coding a DOM id inside a component that can render more than once.
- Verified solution: Generate the id per instance with `useId`.
- Prevention: Any id used for aria-labelledby, aria-describedby or anchors in a shared component must come from `useId` (or be passed in), never a literal. Test a page with two instances and check the labelling of each.
- Regression test: not recorded in the MG-187 log (QA PASS on the verified_fix); add a two-instance test before relying on it.
- Files: MG-187 changed storefront error summary component
- Verified by: qa-engineer (MG-187 verified_fix, 2026-12-17)

### LES-049 (pointer) — A client must call the HTTP method the route exports; a mismatch returns 405
Full entry: `knowledge-shared/LESSONS.md`. Tags: [frontend, backend]. Align each client request method with the route's exported handler; a POST to a PUT-only route returns 405.

### LES-050 (pointer) — A client must not derive a total that depends on a server-side, fee-dependent rule
Full entry: `knowledge-backend/LESSONS.md`. Tags: [frontend, backend]. Display the final per-option figures from the quote endpoint; never recompute a total that depends on server-only rules.

### LES-051 (pointer) — A discount's unit must be defined once; shown, cart and order amounts must match at quantity above 1
Full entry: `knowledge-backend/LESSONS.md`. Tags: [frontend, backend]. Take the discount unit from the shared pricing path, not from each UI surface.
