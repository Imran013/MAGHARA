# MAĞARA — Session Handoff (compact current state)

> Read this first. History: `docs/archive/HANDOFF-2026-12-10-pre-optimization.md`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Product handoff: session #14 (continued 2026-12-15). Claude team sync: 2026-12-15.

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in dev/tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. AI search/RAG out of scope until authorized. Architecture: `docs/architecture/overview.md`; backlog and milestones: `docs/product/backlog.md`.

## 2. Current milestone
M1 complete. **M2 (Catalog) in progress.** Plan `docs/architecture/m2-catalog-admin-plan.md` (defaults D1-D10). Admin API slices: 1 categories/brands/step-up (MG-094) and 2 attributes/options (MG-095) done and pushed. Storefront pages beyond home/auth do not exist yet (menu links land on 404 until M2-M4).

## 2b. Done this session (all pushed through `1ed8b63` plus the team-sync commit)
- MG-106 admin drawer backdrop close, sticky matrix column with focus offset, numeric dates (`format-date.ts`), 320px form overflow.
- MG-107 spec + MG-108 build: `docs/design/motion.md` Revision 4. Cave curtain route transition (`RouteCurtain`, `src/instrumentation-client.ts`), earth/crack impact on nav links and the hero CTA (`EarthLabel`), stone tool cursor via `stone-tool.svg` (hotspot 2 2). **The cursor is TEMPORARILY on the hero `/hediyye-qutulari` CTA** (`.tertiary`): move it to the real gift-box promo surface when it exists. Owner should click-test the cursor.
- MG-111 footer wordmark overlap fixed (stacks below 80rem), `RouteAnnouncer` (focus h1, scroll top, title announced on push).
- MG-109 conditional GUIDE.md line in 20 skills; MG-110 lesson suggestion by path/critical/title (`Applies to`, `Level` columns in `knowledge-shared/INDEX.md`).

## 3. Next steps (exact)
1. **Slice 3 = media upload (S2.4)** per plan row 3 and D5: new dependency `sharp` 0.35.6 exact, untrusted file input. Backend-engineer (Sonnet) with the Opus planning decision recorded if needed; **verifiers security-engineer and code-reviewer**; devops follow-up for the media volume/Caddy. Then slice 4 inventory, slice 5 products/variants (step-up hunks: security-engineer). Strictly sequential; barrel files `admin-api/index.ts`, `catalog/index.ts` pass slice to slice.
2. Admin UI for M2 (categories, brands, attributes, later media/products): frontend + ui-ux-designer after the matching API slice; D10 dev-mode `/media/*` serving task after slice 3.
3. Storefront S2.6-S2.8 (listing, PDP) after slices 3-5. Follow-ups: `api-contracts.md` §5.4 additive edits and MG-094 plan deviations; MG-095 reviewer LOW notes (unit error points at `/body/unit` when type leaves number); DBA review of brand facet.
4. Local run: `npm run dev` (no `-H`), PGlite in `.data/`; site `http://localhost:3000`, admin `http://admin.localhost:3000/admin/giris`. Node scripts need `node --env-file=.env ...`. The Docker stack is production-shaped: not for local dev.
5. Lessons: LES-025..029 recorded (next LES-030). Queued drafts to classify later: MG-089 (frontend + security). New verified reusable fixes go to skills-engineer with `lesson-curation` and must fill `Applies to`/`Level`.
6. CI verified green through `61a1de9`; later pushes not CI-checked. Be economical (weekly limit).
7. Before ending a session: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 4. Working state
`main` pushed. Keep MG-022 open. Never import tests from `src`. Register new admin route factories in `tests/integration/staff/admin-route-declarations.test.ts` and `tests/helpers/staff.ts` (`StaffEnv`). Subagents cannot edit guard paths (`.claude/hooks/**`, settings, CLAUDE.md): Team Lead edits them under an `in_progress` task that owns them. e2e uses fixed port 3100: never run two e2e/dev servers at once.

## 5. Model and routing policy
19 roles including mobile (kept, unused: web only); 52 team skills plus 13 local. Use `team-lead-routing`, `maghara-model-routing` and `.claude/hooks/{model,skill}-policy.json`. Lead Sonnet/medium; decide high-stakes Opus planning without asking and record escalation. Five dispatches per task/role. New work needs its own task and `owned_paths`. Frontend and UX use `ui-ux-pro-max` and `unslop`. Agent `maxTurns` 60 (owner kept it); an agent that hits it is resumed with SendMessage.

## 6. Verification status
Hook tests 731/0. At last gates: lint and typecheck clean, `npm test` 1046 passed (40 skipped, 2 todo), admin e2e 100 passed, storefront+motion e2e 61 passed (QA-run). Rerun `test:pg` and E2E before M2 closes.

## 7. Blockers and decisions
- Business questions Q-01..Q-33 on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11. Q-31 keeps age-restricted sales off.
- Owner decided: custom cursor yes, but only on the gift-box promo surface (supersedes motion.md Revision 3 section 4 "NO"); log in `DECISIONS.md` when the promo surface is built.
- Global `~/.claude/settings.json` has `model: opus`; project setting overrides; do not edit global settings. `.env` is never read or written by agents.

## 8. Owner preferences (keep)
Azerbaijani only to owner; no routine approval prompts; short file-targeted agent prompts; verifiers get changed hunks only; security-engineer only for risk areas; no re-verify after LOW fixes; Team Lead pushes verified green work (non-force) without asking; inline `owned_paths`; task file before dispatch; frontend/QA must self-detect UI defects (LES-025); fast progress.

## 9. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs`.
