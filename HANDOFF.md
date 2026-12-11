# MAĞARA — Session Handoff (compact current state)

> Read this first. History: `docs/archive/HANDOFF-2026-12-10-pre-optimization.md`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Last updated: session #13 (2026-12-11) by Team Lead.

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts and gift boxes (brief: `docs/product/owner-brief.md`). Modular monolith: Next.js 16 App Router + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in tests), own DB sessions/argon2id/staff TOTP/RBAC, Vitest + Playwright + axe, Docker Compose + GitHub Actions. AI search/RAG out of scope until the owner authorizes it. Architecture: `docs/architecture/overview.md`; backlog M0..M11: `docs/product/backlog.md`.

## 2. Current milestone
M1 complete. **M2 (Catalog) in progress.**
- DB layer done: MG-084 (media, brands, categories, attributes, slugs), MG-092 (products, variants, inventory).
- MG-093 done: plan `docs/architecture/m2-catalog-admin-plan.md` (defaults D1-D10 accepted by Team Lead).
- MG-094 done (slice 1: categories + brands + conditional step-up): code-reviewer PASS, security MEDIUM fixed with tests; npm test 998 green; pushed `22b51c9`.

## 3. Next steps (exact)
1. CI verified green through `61a1de9` (2026-12-11). Owner's weekly limit was ~98% used on 2026-12-11: resume after reset.
2. Slice 2 = **MG-095 attributes + options**: task file `.claude/team/tasks/MG-095.md` written (status todo), NOT yet dispatched. Dispatch backend-engineer (default Sonnet), verifier code-reviewer. Next free task id: MG-096.
3. Slices after: 3 media (sharp dep + uploads: security-engineer + code-reviewer), 4 inventory, 5 products/variants (step-up hunks: security-engineer). Strictly sequential; barrel files `admin-api/index.ts`, `catalog/index.ts` pass slice to slice.
4. Follow-ups: `api-contracts.md` §5.4 additive edits (D4 idempotency, GET /admin/media/{id}, conflict codes); note plan deviations from MG-094 (flat GET /categories, 23001+23503 -> in-use, JS `Intl.Collator('az')` sort, no `imageMediaId` yet); admin UI + storefront S2.6-S2.8 later; DBA review of brand facet.
5. Lessons: 7 drafts queued (>= 5): run `skills-engineer` (Haiku) batch curation. HANDOFF must stay <= 800 words.
6. Low priority: `scripts/db/grants.sql` revoke writes on views (needs a task with that owned path); resend-verification (archive §17a).
7. Before ending a session: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 4. Working state
Branch `main`, pushed through `22b51c9`; later local docs commit (MG-094 lesson classification) pushed with this handoff. Uncommitted and not ours: `hdr.json`, `Learning.code-workspace`; `next-env.d.ts` never commit. Open task: MG-022 (team-lead, long-lived guard-path owner task; keep open). Component tests in `tests/components/` (never import `tests/**` from `src/**`). Local dev: PGlite in `.data/`; scripts need Node `--env-file`. Hook exception trusts `scripts/db/**` and `src/db/**`: check `git diff scripts/db src/db` before use. Admin route tests: SEC-43 test registers handlers in `tests/integration/staff/admin-route-declarations.test.ts` and `tests/helpers/staff.ts` (`StaffEnv`): every new admin route factory must be added there.

## 5. Model and routing policy
Authoritative: `.claude/hooks/model-policy.json`; Team Lead skill `maghara-model-routing`. Team Lead Sonnet/medium. Backend, architect, security, AI, frontend, UI/UX, QA default Sonnet (max Opus); DBA, DevOps, code-reviewer fixed Sonnet; SEO Haiku (max Sonnet); skills, prompt, docs fixed Haiku. Opus only via task front matter escalation fields (`model_agent`, `model_to`, `escalation_reason`, plus `complexity: critical` + `opus_justification`). Owner rule: Team Lead judges importance; important areas (payments/orders, auth, inventory concurrency, core DB, AI/RAG, security design, architecture) get Opus at least for planning, then back to default; never ask the owner. Owner 2026-12-10: run backend on Sonnet. Max 5 dispatches per task+agent.

## 6. Verification status
`node .claude/hooks/test/hooks.test.mjs` 631/0. npm test 998 passed (40 skipped, 2 todo), typecheck and lint clean at `22b51c9`. `test:pg` and E2E last green earlier (session #7/#11); rerun before M2 closes.

## 7. Blockers and decisions
- Business questions Q-01..Q-33 on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11. Q-31 keeps age-restricted sales off.
- Global `~/.claude/settings.json` has `model: opus`; project setting overrides; do not edit global settings.
- No Opus savings claimed until comparable tasks run (`node .claude/team/bin/team-status.mjs`).

## 8. Owner preferences (keep)
Azerbaijani only to owner; no routine approval prompts; short file-targeted agent prompts; verifiers get changed hunks only; tiered security verification (security-engineer only for auth/sessions/crypto, secrets, permissions/hooks/settings, new deps, DB grants, LLM surface); no re-verify after LOW fixes with exact fix; Team Lead pushes verified green work (non-force) without asking; task `owned_paths` as inline lists; create task file before dispatch.

## 9. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs`.
