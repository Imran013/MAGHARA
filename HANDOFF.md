# MAĞARA — Session Handoff (compact current state)

> Read this first. History: `docs/archive/HANDOFF-2026-12-10-pre-optimization.md`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Last updated: session #14 (2026-12-11) by Team Lead.

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. AI search/RAG out of scope until authorized. Architecture: `docs/architecture/overview.md`; backlog: `docs/product/backlog.md`.

## 2. Current milestone
M1 complete. **M2 (Catalog) in progress.**
DB layer done (MG-084, MG-092); plan `docs/architecture/m2-catalog-admin-plan.md` (MG-093, defaults D1-D10); MG-094 slice 1 (categories, brands, step-up) done and pushed.

## 2b. Admin UI + motion work (session #14, owner-driven)
Owner found the admin panel UI sloppy (uneven frames, underlined role links, small-screen overflow, uneven dashboard cards) and demanded frontend/QA self-detect defects. Done and pushed: MG-096 (admin polish, QA fixed 320px top bar, `tests/e2e/admin/responsive.spec.ts`), MG-103 (equal-height dashboard cards), MG-097 (motion spec Revision 3 in `docs/design/motion.md` + `xdragency-notes.md`, from xdragency.az: cave-mouth route loader, heavy scroll reveal, animated underline, no custom cursor), MG-098 (motion slice 1: tokens, `.mg-link`/`.mg-link-nav` underline, reduced-motion collapse, `tests/e2e/motion/links.spec.ts`), MG-104 (LES-025..029). **LES-025 (critical): every UI task must render all pages/states at 320/375/768/1024/1440, view screenshots, sweep the defect class, and put "full sweep + screenshots" in acceptance criteria.**
In flight: **MG-105** (frontend-engineer, full admin consistency sweep, verifier qa-engineer, dispatched, not yet reported). Then motion slices per `motion.md`: MG-099 cards/buttons/torch edge, MG-100 numbered eyebrows + scroll reveal, MG-101 cave route transition (View Transitions; admin 160 ms cross-fade), MG-102 optional cursor (spec says NO; owner decision). Create new task ids from MG-106.

## 3. Next steps (exact)
1. CI verified green through `61a1de9`; later pushes (through `2731884`) not yet CI-checked. Owner's weekly limit was ~98% used earlier: be economical.
2. Slice 2 = **MG-095 attributes + options**: task file `.claude/team/tasks/MG-095.md` written (status todo), NOT yet dispatched. Dispatch backend-engineer (default Sonnet), verifier code-reviewer. Do after MG-105.
3. Slices after: 3 media (sharp dep + uploads: security-engineer + code-reviewer), 4 inventory, 5 products/variants (step-up hunks: security-engineer). Strictly sequential; barrel files `admin-api/index.ts`, `catalog/index.ts` pass slice to slice.
4. Follow-ups: `api-contracts.md` §5.4 additive edits and MG-094 plan deviations (flat GET /categories, JS `Intl.Collator('az')` sort, no `imageMediaId`); storefront S2.6-S2.8 later; DBA review of brand facet.
5. Lessons: LES-025..029 recorded (next LES-030). Still queued without LES: MG-089 (frontend + security drafts in `.claude/team/state/lesson-drafts.json`, task file has none). HANDOFF must stay <= 800 words.
6. Low priority: `scripts/db/grants.sql` revoke writes on views (needs a task with that owned path); resend-verification (archive §17a).
7. Before ending a session: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 4. Working state
Branch `main`, pushed through `22b51c9`; later local docs commit (MG-094 lesson classification) pushed with this handoff. Uncommitted and not ours: `hdr.json`, `Learning.code-workspace`; `next-env.d.ts` never commit. Open task: MG-022 (team-lead, long-lived guard-path owner task; keep open). Component tests in `tests/components/` (never import `tests/**` from `src/**`). Local dev: PGlite in `.data/`; scripts need Node `--env-file`. Hook exception trusts `scripts/db/**` and `src/db/**`: check `git diff scripts/db src/db` before use. Admin route tests: SEC-43 test registers handlers in `tests/integration/staff/admin-route-declarations.test.ts` and `tests/helpers/staff.ts` (`StaffEnv`): every new admin route factory must be added there.

## 5. Model and routing policy
Authoritative: `.claude/hooks/model-policy.json`; skill `maghara-model-routing`. Team Lead Sonnet/medium; most agents default Sonnet; DBA, DevOps, code-reviewer fixed Sonnet; SEO, skills, prompt, docs Haiku. Opus only via task front matter escalation fields. Owner rule: Team Lead judges importance (payments/orders, auth, inventory concurrency, core DB, AI/RAG, security design, architecture get Opus for planning only); never ask the owner. Backend on Sonnet. Max 5 dispatches per task+agent. A task's `owned_paths` bind the dispatched agent's writes: new work needs its own task file.

## 6. Verification status
`node .claude/hooks/test/hooks.test.mjs` 631/0. npm test 1001 passed (40 skipped, 2 todo), typecheck and lint clean at `a9a3260`; admin e2e 59/59 incl. axe, motion e2e 7/7. One unidentified one-off unit test failure seen once (not reproduced in 4 reruns). Vitest component project only runs `tests/components/**/*.test.tsx`. `test:pg` and E2E last green earlier (session #7/#11); rerun before M2 closes.

## 7. Blockers and decisions
- Business questions Q-01..Q-33 on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11. Q-31 keeps age-restricted sales off.
- Global `~/.claude/settings.json` has `model: opus`; project setting overrides; do not edit global settings.
- No Opus savings claimed until comparable tasks run (`node .claude/team/bin/team-status.mjs`).

## 8. Owner preferences (keep)
Azerbaijani only to owner; no routine approval prompts; short file-targeted agent prompts; verifiers get changed hunks only; tiered security verification (security-engineer only for auth/sessions/crypto, secrets, permissions/hooks/settings, new deps, DB grants, LLM surface); no re-verify after LOW fixes with exact fix; Team Lead pushes verified green work (non-force) without asking; task `owned_paths` as inline lists; create task file before dispatch.

## 9. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs`.
