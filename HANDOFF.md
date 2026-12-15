# MAĞARA — Session Handoff (compact current state)

> Read this first. History: `docs/archive/` (latest: `HANDOFF-2026-12-15-m2-closeout.md`). Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Product handoff: session #16, updated 2026-12-15 (M2 closed).

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in dev/tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. Architecture: `docs/architecture/overview.md`; milestones: `docs/product/backlog.md`.

## 2. Current milestone
M1 and **M2 (Catalog) complete**: admin catalog, public catalog API, demo seed (run on owner's dev DB 2026-12-15, 40 products), storefront listing (MG-137), PDP (MG-138), boxes empty-state shell (MG-139), lang-switcher label fix (MG-140), test fixes (MG-141). Full verification green (QA, MG-141). Not checked: S2.9 brand facets, S2.10 age-restricted vs ADR-022 §4 (code has `ageRestricted` in API/cards/PDP/admin).
**UX polish done 2026-12-15 (QA-verified, pushed):** MG-142 curtain drop 600ms + hold 120ms + rise 600ms (cap 1200ms, CSS failsafe 3s), curtain model/wordmark ~1.5x, stone cursor on header nav tabs; MG-143 stone cursor on footer link columns (`.cols a`; footer home wordmark stays system cursor). Cursor is now on hero CTA, header nav, footer (`docs/design/motion.md` Rev. 4). Owner said "hələki əladı"; owner should still click-test cursor and curtain feel (headless can't show the cursor image); tune durations if needed.

**Initial design pass 2026-12-15 (QA-verified):** MG-144 spec `docs/design/initial-design-gaps.md` (6 items); MG-145 done items 1,2,3,6 (hero cave window, recipients + ember bands, six footer placeholder pages, hero type); MG-146 fixed stale RouteCurtain unit test. Remaining: items 4 (shared empty/OOS/error states) and 5 (mobile menu/footer seams). Unbuilt routes: /hediyye-tap, /oz-qutunu-yarat (404; hero CTA, nav, footer link there).

**Progress log (update after every step; owner may hit the limit overnight):** MG-144..147 done, QA-verified, pushed (HEAD 5411040: items 1-6 of the gaps doc all done). MG-148 (logo link axe `label-content-name-mismatch` fix via sr-only tail in Wordmark; new `tests/e2e/a11y/logo-link.spec.ts`) QA-verified, committed and pushed (owner authorized pushes overnight, non-force). Minor: accessible name reads "MAĞAR A" (space before SVG glyph); low priority. Lesson draft queued (aria-label vs split/glyph visible text). 5 lesson drafts now queued: batch-curate via skills-engineer (Haiku). Remaining ideas after that: build /hediyye-tap and /oz-qutunu-yarat (currently 404; they belong to M4), M4 gift boxes planning.

**M4 started (overnight):** MG-149 (DBA) = schema+migration 0011 for packaging_options (+translations, media), gift_box_compositions, gift_box_components + inventory FK; QA-verified (PGlite + real PG), committed and pushed. Not yet done (service/later migration): gift-box publish guard (>=1 component), gift_box_availability_v, product_age_effective_v extension for boxes. MG-149 pushed (fa55a19). MG-150 admin API for packaging (src/lib/packaging, `catalog.read/write`, If-Match, audit) + MG-151 inventory left-join fix (packaging stock list/adjust) QA-verified (incl. guard probes), committed+pushed (672b633). MG-152 curated gift box admin API (`/api/v1/admin/gift-boxes`, src/lib/giftboxes, migration 0012 publish guard) QA-verified, committed+pushed. **Decision (Team Lead, 2026-12-15):** a published box may keep a component later archived/unpublished; the storefront boxes slice (MG-153) must treat such a box as unavailable (filter on component published+active and stock). Generic `/admin/products/{id}/*` routes still work on boxes (DB guard protects publish). No component age-gating yet (ADR-022 §4 follow-up for boxes). MG-152 pushed (2dbcbe9). MG-153 public API `GET /api/v1/gift-boxes` + `/{slug}` (availableUnits, available, unavailableReason, contents) QA-verified, committed+pushed; storefront must use it (not `/products?kind=gift_box`, whose inStock ignores components). NEXT: MG-154 storefront boxes listing/detail UI (replace empty-state shell), then admin UI for packaging/boxes, then builder S4.3/S4.4. Open follow-ups: (a) admin inventory UI `src/components/admin/inventory/InventoryWorkspace.tsx:265` links packaging rows to `/admin/mehsullar/null` (frontend fix: no link); (b) packaging list has no pagination (nextCursor always null); (c) one flaky network test (UND_ERR_SOCKET) seen once. Next: ( security_risk standard -> have QA check authz, consider security-engineer for permission/CSRF review). Next: curated boxes admin API (MG-151), public API boxes listing/detail, storefront boxes UI (replace empty-state shell), then builder API/UI (S4.3/S4.4). One task per slice, QA-verify each, push after each (plain `git push` as a standalone command; chained commands trigger a prompt hook). Lesson curation deferred (4 queued).

## 3. Next steps (exact)
**Owner decisions 2026-12-15:** M3 moved to the END; search will be built directly as RAG (AI search authorized at that milestone). **Immediate goal: a presentable initial site design.**
1. (Done: UX.1/UX.2, see section 2.) Optional hardening: curtain drop/rise test is loose (assert computed `transition-duration` 600ms).
2. **Next: `ui-ux-designer`**: list initial-design gaps (homepage blocks, nav, footer, PDP/listing polish), then implement via frontend-engineer, QA verifies.
3. Then M4 gift boxes, M5 cart/checkout, M6 payments; M3 last. Update `docs/product/backlog.md` order when planned.
4. Open: MG-089 (no draft text), MG-114 (needs QA verification). Lessons LES-025..033 recorded (next LES-034); curate at 5 queued.
5. Local run: `npm run dev` (no `-H`), PGlite in `.data/`; site `http://localhost:3000`, admin `http://admin.localhost:3000/admin/giris`. `staff:recover` for a lost password. Before ending: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 4. Working state
`main` pushed through MG-143 (clean tree; no open tasks). `next-env.d.ts` flips: `git restore`, never commit. **Owner: do NOT use Opus for any agent** (memory `owner-no-opus`; its MEMORY.md index line is missing because a hook blocked it). Never import tests from `src`. Register admin route factories in `tests/integration/staff/admin-route-declarations.test.ts` and `tests/helpers/staff.ts`. Subagents cannot edit guard paths; create/edit task files with Write/Edit (shell writes are blocked); bugfix tasks need `lesson_class`; `security_risk` is `low|standard|critical`. e2e uses port 3100: one e2e/dev server at a time (PGlite single writer: stop `next dev` before seed).

## 5. Model and routing policy
19 roles; skills per `.claude/hooks/skill-policy.json`. Lead Sonnet/medium. Five dispatches per task/role. `maxTurns` 60; resume with SendMessage. Frontend/UX: `ui-ux-pro-max`, `unslop`.

## 6. Blockers and decisions
- Q-01..Q-33 on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11.
- Cursor scope: gift-box promo surface (+ nav tabs when UX.2 built); log in `DECISIONS.md`.
- Global `~/.claude/settings.json` has `model: opus`; project overrides; do not edit. Never read or write `.env`.

## 7. Owner preferences (keep)
Owner wants real agents used for implementation and independent QA (do not self-fix beyond trivial, and always make a task file). Fewer agent calls; short file-targeted prompts; verifiers get changed hunks only; security-engineer only for risk areas; no re-verify after LOW fixes; Team Lead pushes verified green work (non-force) without asking; inline `owned_paths`; task file before dispatch; "stay on plan, full speed". Suggest `/clear` at task boundaries.

## 8. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run test:e2e` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs`.
