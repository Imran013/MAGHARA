# MAĞARA — Session Handoff (compact current state)

> Read this first. History lives in `docs/archive/HANDOFF-2026-12-10-pre-optimization.md` (full pre-optimization handoff: completed work, decisions, test history, old next steps). Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Last updated: session #12 (2026-12-10) by Team Lead.

## 1. Product and stack (one paragraph)
Azerbaijani-language e-commerce site for men's gifts and gift boxes (owner brief: `docs/product/owner-brief.md`). Modular monolith: Next.js 16 App Router + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in tests), own DB sessions/argon2id/staff TOTP/RBAC, Vitest + Playwright + axe, Docker Compose + GitHub Actions. AI search/RAG is out of scope until the owner authorizes it. Architecture: `docs/architecture/overview.md`; backlog M0..M11: `docs/product/backlog.md`.

## 2. Current milestone
**M1 (identity + admin shell) complete. M2 (Catalog) STARTED (owner approved "m2 e bashla", 2026-12-10).** MG-084 (DB part 1: media, brands, categories, attributes, slug registry; migrations 0007/0008) done, code-reviewer PASS, pushed as `c580d8b` (CI for it not yet checked). MG-092 (DB part 2: products, variants, inventory, product age view; migrations 0009/0010) done, code-reviewer PASS (id MG-085 was already taken by M1 follow-ups; highest id is MG-092, check `ls .claude/team/tasks` before creating a task). MG-093 (plan `docs/architecture/m2-catalog-admin-plan.md`, defaults D1-D10 accepted) done. MG-094 (admin API slice 1: categories + brands, conditional step-up) done, code-reviewer PASS + security fix applied (npm test 998). Next: slice 2 attributes (MG-095), then 3 media (security-engineer: sharp dep), 4 inventory, 5 products; backend on Sonnet. Lesson drafts queued: 23001 RESTRICT mapping, step-up must compare effective derived values.

## 3. Active tasks
- **Done sessions #9-#10:** MG-077, MG-080..083 (admin shell, sign-in, invite/TOTP/reset, staff/roles/audit screens); owner-verified in the browser. Details: task files.
- **MG-083 follow-ups (done in #11 except):** Playwright live run needs a dependency decision.
- **Session #11 (2026-12-10), M1 closed:** MG-085..091 (staff/audit search, step-up dialogs, TOTP QR, jsdom component tests, SessionGuard fix, Playwright e2e + axe, CI e2e job). All verified; details in task files and archive. Owner: M2 may start only after M1 (done).
- **MG-022 (team-lead, in_progress):** long-lived guard-path owner task for settings/hooks edits; keep open.

## 4. Working state
Branch `main` at `d557850` (pushed; CI green on the MG-092 commit `9014ae3`, later doc/policy commits still running). Uncommitted: `next-env.d.ts` (never commit), `hdr.json` and `Learning.code-workspace` (not ours). 3 lesson drafts queued (MG-077 new, MG-089 new, one earlier); batch-curate at >= 5. Component tests live in `tests/components/` (Docker build has no `tests/` dir: never import `tests/**` from `src/**`). Local dev: PGlite in `.data/`; scripts need Node's `--env-file` flag with the local env file. Hook exception trusts `scripts/db/**` and `src/db/**`: check `git diff scripts/db src/db` before use.

## 5. Model and routing policy (authoritative: `.claude/hooks/model-policy.json`; routing: Team Lead skill `maghara-model-routing`)
Team Lead Sonnet/medium. Defaults: Sonnet — architect, security, backend, AI, frontend, UI/UX, QA (max Opus; owner decision 2026-12-10: frontend/UI-UX/QA never on Haiku, Opus for hard tasks); DBA, DevOps, code-reviewer (fixed Sonnet). Haiku — SEO (max Sonnet); skills, prompt, docs (fixed Haiku). Escalation = task front matter (`model_agent`, `model_to`, `escalation_reason`; Opus-capable agents (max Opus): architect, security, backend, AI, frontend, UI/UX, QA. Opus also `complexity: critical` + `opus_justification`). Owner rule (2026-12-10): Team Lead judges importance; important areas (payments/orders, auth, inventory concurrency, core DB, AI/RAG, security design, architecture) are raised to Opus automatically, at least for planning, then back to default; unimportant work stays on default; never ask the owner (see routing skill). Hook enforces; max 5 dispatches per task+agent.

## 6. Verification and CI status
`node .claude/hooks/test/hooks.test.mjs` 631/0. Smoke: project settings give Sonnet main model (global `opus` overridden); QA now defaults to Sonnet. Website suites last green at session #7 (npm test 798, test:pg 835, E2E 78/78). npm test 845 at `2c3e065`. Check CI: `gh run list --branch main --workflow CI --limit 3`.

1. `git status`; `gh run list --branch main --workflow CI --limit 3`; fix anything red.
2. Plan M2 catalog admin API (categories, brands, attributes, products, media, inventory) per `docs/product/backlog.md`: Opus planning task first (architect), then Sonnet implementation; new ids after MG-092.
3. Low priority: `scripts/db/grants.sql` revoke writes on views (needs a task with that owned path).
3. Small chore: `scripts/db/grants.sql` should revoke write privileges on views (needs a task with that owned path; low priority, view is non-updatable).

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
