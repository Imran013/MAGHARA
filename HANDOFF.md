# MAĞARA — Session Handoff (compact current state)

> Read this first. History: `docs/archive/HANDOFF-2026-12-10-pre-optimization.md`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Product handoff: session #15, updated 2026-12-15 (storefront S2.7 PDP verified).

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in dev/tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. AI search/RAG out of scope until authorized. Architecture: `docs/architecture/overview.md`; milestones: `docs/product/backlog.md`.

## 2. Current milestone
M1 complete. **M2 (Catalog) in progress.** Plan `docs/architecture/m2-catalog-admin-plan.md` (D1-D10).
- **Backend: all five slices done and pushed** (through `f446edd`): categories/brands (MG-094), attributes/options (MG-095), media with `sharp` (MG-112/115, security-reviewed), inventory (MG-120), products/variants (MG-121; step-up hunks security-reviewed, LOW only).
- **Admin UI done:** F0-F5 (shared components, "Kataloq" nav, brands, attributes, options, categories); QA e2e green. Spec `docs/design/admin-catalog.md` covers only those three areas.
- **Public catalog API done and pushed** (MG-135, `c3af836`): `GET /products`, `/categories`, `/products/{slug}`; code-reviewer clean. Gaps: no attribute facets (no `category_facets` table), `position` sort = newest, no stock qty, no public cache (no-store).
- **Demo seed done and pushed** (MG-136, `6c9ebe9`): `npm run db:seed:demo` (40 products, idempotent, dev/test only). CLI not yet run on the owner's real dev DB.
- **Listing UI MG-137 verified by QA (e2e 26/26) and pushed** (az `/kataloq/...`, en `/en/catalog/...`). Not built: boxes index `/hediyye-qutulari` shell (S2.8).
- **Stone cursor is TEMPORARILY on the hero `/hediyye-qutulari` CTA** (`docs/design/motion.md` Rev. 4); owner also wants it on header nav tabs (UX.2). Owner should click-test.

## 3. Next steps (exact)
1. **MG-139 boxes shell S2.8 done** (QA-verified, e2e 16/16; `/hediyye-qutulari` + `/en/gift-boxes` empty state, list slot `BoxListItem[]`=[] until M4; no `/oz-qutunu-yarat` page yet). **Owner: after boxes tab and current work, run `npm run db:seed:demo` (owner's `next dev` must be stopped first: PGlite single writer); also fix lang-switcher aria-label vs visible text (axe label-content-name-mismatch, `src/components/layout`).** **Plan for next session (Team Lead decided, stay on plan):** (a) check S2.10 age-restricted (ADR-022 §4) status vs code and S2.9 brand facets; (b) one small frontend task: lang-switcher aria-label fix (MG-140); (c) M2 close-out verification (full lint/typecheck/`npm test`/Playwright, `test:pg` with Docker incl. `products.pg.test.ts`); (d) with owner's `next dev` stopped, run demo seed; (e) then M3 S3.1 search API+page (`docs/design/pages/search.md`). Earlier: MG-138 PDP S2.7 done (QA-verified, e2e 28/28; gaps: no cart so no qty/add-to-cart, variant radio is one flat group, no stock qty/delivery/Qulluq, no box/similar shelves). One frontend task at a time (e2e port 3100: one server at a time).
2. MG-137 leftovers: pages call route handlers in-process (a typed service export from `src/server/catalog-public` would be cleaner); numbered pages cost N queries (keyset only); unknown category returns 200 + not-found UI because of `loading.tsx`; header/footer axe `label-content-name-mismatch` (language switcher aria-label "Azərbaycanca" vs "AZ"; owner: `src/components/layout`, predates MG-137); no "Daha çox göstər", no price slider; `listing` messages added to `src/messages/*.json`.
3. Before M2 closes: `test:pg` (Docker) incl. `products.pg.test.ts` (never run); full `npm test`, Playwright, lint, typecheck.
4. Backlog (`docs/product/backlog.md` "Polish backlog"): UX.1 curtain holds longer; UX.2 stone cursor on nav tabs (confirm footer).
7. Local run: `npm run dev` (no `-H`), PGlite in `.data/`; site `http://localhost:3000`, admin `http://admin.localhost:3000/admin/giris`. Scripts need `node --env-file=.env ...`. Docker stack is production-shaped, not for local dev. `staff:recover` for a lost password.
8. Lessons: LES-025..033 recorded (next LES-034). Still queued: MG-089 (no draft text), MG-114 (needs QA verification). Curate at 5. CI verified only through `61a1de9`.
9. Before ending: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 4. Working state
`main` pushed through `f3a193f` (MG-138); MG-139 committed after. `next-env.d.ts` flips: `git restore`, never commit. All tasks MG-022/095/129 closed by owner decision; no open tasks. **Owner: do NOT use Opus for any agent (memory `owner-no-opus`; its MEMORY.md index line is missing because a hook blocked it, needs owner approval).** Never import tests from `src`. Register admin route factories in `tests/integration/staff/admin-route-declarations.test.ts` and `tests/helpers/staff.ts`. Subagents cannot edit guard paths; create task files with Write (not shell); `security_risk` is `low|standard|critical`. e2e uses port 3100: one e2e/dev server at a time.

## 5. Model and routing policy
19 roles; skills per `.claude/hooks/skill-policy.json`. Lead Sonnet/medium; no high effort for admin work. Five dispatches per task/role. `maxTurns` 60; resume with SendMessage. Frontend/UX: `ui-ux-pro-max`, `unslop`.

## 7. Blockers and decisions
- Q-01..Q-33 on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11.
- Cursor scope: gift-box promo surface (+ nav tabs when UX.2 built); log in `DECISIONS.md`.
- Global `~/.claude/settings.json` has `model: opus`; project overrides; do not edit. Never read or write `.env`.

## 8. Owner preferences (keep)
Fewer agent calls (~60k startup tokens each); Team Lead does small fixes itself; owner noted Team Lead token use is high: suggest `/clear` at task boundaries. Azerbaijani only to owner; no routine approval prompts; short file-targeted prompts; verifiers get changed hunks only; security-engineer only for risk areas; no re-verify after LOW fixes; Team Lead pushes verified green work (non-force) without asking; inline `owned_paths`; task file before dispatch; frontend/QA self-detect UI defects; "stay on plan, full speed".

## 6. Follow-ups
Older follow-ups (media/Caddy, UI polish, admin leftovers, last full verification numbers): `docs/archive/HANDOFF-2026-12-15-followups.md`. Rerun full lint/typecheck/`npm test`/Playwright/`test:pg` before M2 closes.

## 9. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs`.
