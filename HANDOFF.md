# MAĞARA — Session Handoff (compact current state)

> Read this first. History lives in `docs/archive/HANDOFF-2026-12-10-pre-optimization.md` (full pre-optimization handoff: completed work, decisions, test history, old next steps). Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Last updated: session #12 (2026-12-10) by Team Lead.

## 1. Product and stack (one paragraph)
Azerbaijani-language e-commerce site for men's gifts and gift boxes (owner brief: `docs/product/owner-brief.md`). Modular monolith: Next.js 16 App Router + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in tests), own DB sessions/argon2id/staff TOTP/RBAC, Vitest + Playwright + axe, Docker Compose + GitHub Actions. AI search/RAG is out of scope until the owner authorizes it. Architecture: `docs/architecture/overview.md`; backlog M0..M11: `docs/product/backlog.md`.

## 2. Current milestone
**M1 (identity + admin shell) complete. M2 (Catalog) STARTED (owner approved "m2 e bashla", 2026-12-10).** MG-084 (DB part 1: media, brands, categories, attributes, slug registry; migrations 0007/0008) done, code-reviewer PASS, pushed as `c580d8b` (CI for it not yet checked). MG-092 (DB part 2: products, variants, inventory, product age view; migrations 0009/0010) done, code-reviewer PASS (id MG-085 was already taken by M1 follow-ups; highest id is MG-092, check `ls .claude/team/tasks` before creating a task). Next: M2 catalog admin API.

## 3. Active tasks
- **Done sessions #9-#10:** MG-077, MG-080..083 (admin shell, sign-in, invite/TOTP/reset, staff/roles/audit screens); owner-verified in the browser. Details: task files.
- **MG-083 follow-ups (done in #11 except):** Playwright live run needs a dependency decision.
- **Session #11 (2026-12-10), M1 closed except owner checks:** MG-085/086 (staff/audit search, labels, step-up + session dialogs, real `/admin` home, `/en` mail links, neutral used-verify state), MG-087 (TOTP QR, `qrcode-generator@2.0.4`), MG-088 (jsdom component tests, 4 pinned devDeps), MG-089 (SessionGuard idle-bypass fix; lesson class new, queued), MG-090 (Playwright e2e + axe, 19 specs, `npm run test:e2e`, scratch PGlite, system Chrome), MG-091 (CI `e2e` job simplified; first CI run must confirm Chrome on runner). All security/QA verified. Owner OK'd the admin panel and these deps. Owner said: do NOT start M2 until M1 is finished. MG-084 (M2 DB part 1) is DONE (see §7).
- **MG-022 (team-lead, in_progress):** long-lived guard-path owner task for settings/hooks edits; keep open.

## 4. Working state
Branch `main` at `c580d8b` (pushed; CI on it unchecked; last known green `1c8a42b`). Uncommitted: `next-env.d.ts` (never commit), `hdr.json` and `Learning.code-workspace` (not ours). 3 lesson drafts queued (MG-077 new, MG-089 new, one earlier); batch-curate at >= 5. Component tests live in `tests/components/` (Docker build has no `tests/` dir: never import `tests/**` from `src/**`). Local dev: `.env` + PGlite in `.data/` exist; `next.config.ts` keeps PGlite external. Scripts do not load `.env`: use `node --env-file=.env ...` (staff:bootstrap needs the same, owner runs it). Hook exception trusts `scripts/db/**` and `src/db/**`: check `git diff scripts/db src/db` before use.

## 5. Model and routing policy (authoritative: `.claude/hooks/model-policy.json`; routing: Team Lead skill `maghara-model-routing`)
Team Lead Sonnet/medium. Defaults: Sonnet — architect, security, backend, AI (max Opus); DBA, DevOps, code-reviewer (fixed Sonnet). Haiku — frontend, UI/UX, QA, SEO (max Sonnet); skills, prompt, docs (fixed Haiku). Escalation = task front matter (`model_agent`, `model_to`, `escalation_reason`; Opus also `complexity: critical` + `opus_justification`). Hook enforces; max 5 dispatches per task+agent.

## 6. Verification and CI status
`node .claude/hooks/test/hooks.test.mjs` 618/0. Smoke: project settings give Sonnet main model (global `opus` overridden); QA dispatch ran on Haiku. Website suites last green at session #7 (npm test 798, test:pg 835, E2E 78/78). npm test 845 at `2c3e065`. Check CI: `gh run list --branch main --workflow CI --limit 3`.

## 7. Exact next actions (on "davam et")
1. `git status`; `gh run list --branch main --workflow CI --limit 3`; fix anything red (check `c580d8b`: new migrations 0007/0008, PG18 job).
2. DONE as MG-092 (kept for reference; plan the M2 catalog admin API next per `docs/product/backlog.md`): products, variants, product_* tables, inventory, product age view per `docs/architecture/database/schema.md` §5+. Carry-over acceptance from MG-084 review: (a) add FKs for `slug_registry.product_id`/`slug_redirects.product_id` (plain uuid now; page_id waits for M9); (b) extend `slug_redirects_not_live` to products and make `attributes_type_immutable` real (needs `product_attribute_values`), with tests; (c) slug change A->B->A must delete the same-entity redirect for the reclaimed slug (self-redirect loop), with test; (d) Q-SRCH-4 `category_translations_search_name_trgm_idx` belongs to M3 search.
3. Small chore: `scripts/db/grants.sql` should revoke write privileges on views (needs a task with that owned path; low priority, view is non-updatable).
4. Remaining D2 items: owner browser a11y/visual check; one ui-ux-designer visual pass over customer auth + admin; staff search input does not resync on back/forward; step-up accepts TOTP only.
5. Small M1 follow-ups (archive §17a): resend-verification.
6. Cost check later: `node .claude/team/bin/team-status.mjs --since 2026-12-10`.
7. Before ending a session: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 8. Unresolved decisions / blockers
- Business questions Q-01..Q-33 stay on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11.
- Global `~/.claude/settings.json` has `model: opus`; the project setting overrides it, we do not edit global settings (needs owner approval).
- Estimated Opus savings are NOT claimed until comparable tasks run; baseline reproducible with `node .claude/team/bin/team-status.mjs`.

## 9. Owner preferences (keep)
Talk to owner in Azerbaijani only; no routine approval prompts; short file-targeted agent prompts; verifiers get changed hunks only; tiered security verification (security-engineer only for auth/sessions/crypto, secrets, permissions/hooks/settings, new deps, DB grants, LLM surface); Team Lead pushes verified green work without asking (non-force); task `owned_paths` as inline lists; create task file before dispatch.

## 10. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs` · local run without Docker: archive §16.
