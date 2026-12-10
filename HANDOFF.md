# MAĞARA — Session Handoff (compact current state)

> Read this first. History lives in `docs/archive/HANDOFF-2026-12-10-pre-optimization.md` (full pre-optimization handoff: completed work, decisions, test history, old next steps). Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Last updated: session #8 (2026-12-10) by Team Lead.

## 1. Product and stack (one paragraph)
Azerbaijani-language e-commerce site for men's gifts and gift boxes (owner brief: `docs/product/owner-brief.md`). Modular monolith: Next.js 16 App Router + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in tests), own DB sessions/argon2id/staff TOTP/RBAC, Vitest + Playwright + axe, Docker Compose + GitHub Actions. AI search/RAG is out of scope until the owner authorizes it. Architecture: `docs/architecture/overview.md`; backlog M0..M11: `docs/product/backlog.md`.

## 2. Current milestone
**Website work is PAUSED by owner order (2026-12-10).** Priority now is team cost reduction (MG-078). Website state when paused: M1 (identity and admin shell): DB 0003, staff auth, staff API, customer auth + pages done; **D2 admin shell + staff auth pages** is the next product item (see `docs/design/pages/admin-shell.md`). CI was green on `1a234b0`.

## 3. Active tasks
- **MG-078 (team-lead, in_progress):** cost-efficient multi-agent architecture. Done: `model-policy.json` + hook allowlist/escalation/loop cap/model-mismatch log; session-start safety; lesson classes; usage report (`team-status.mjs`); `checkpoint.mjs`; agent frontmatter (model/effort/maxTurns, slim preload); settings `model: sonnet`, `effortLevel: medium`; hook tests 618/0. Remaining: see §7.
- **MG-077 (backend-engineer, in_progress):** flaky forged-cursor test fix; uncommitted edits in `src/server/shared/cursor.ts`, `tests/integration/staff/*`. Needs verifier (security-engineer, small diff). Website-adjacent: finish only if cheap, else leave.
- **MG-022 (team-lead, in_progress):** long-lived guard-path owner task for `.claude/settings.json` / hooks; keep open so Team Lead hook edits do not prompt the owner.

## 4. Working state
Branch `main`; uncommitted: MG-078 files (`.claude/**`, `CLAUDE.md`, `docs/team/**`, `HANDOFF.md`, `docs/archive/**`), MG-077 files, `next-env.d.ts` (flips dev/build, never commit), `hdr.json` and `Learning.code-workspace` (not ours). Nothing pushed for MG-078 yet.

## 5. Model and routing policy (authoritative: `.claude/hooks/model-policy.json`; routing: `maghara-team-protocol` §Routing)
Team Lead Sonnet/medium. Defaults: Sonnet — architect, security, backend, AI (max Opus); DBA, DevOps, code-reviewer (fixed Sonnet). Haiku — frontend, UI/UX, QA, SEO (max Sonnet); skills, prompt, docs (fixed Haiku). Escalation = task front matter (`model_agent`, `model_to`, `escalation_reason`; Opus also `complexity: critical` + `opus_justification`). Hook enforces; max 5 dispatches per task+agent.

## 6. Verification and CI status
`node .claude/hooks/test/hooks.test.mjs` 618/0. Website suites last green at session #7 (npm test 798, test:pg 835, E2E 78/78). CI after MG-078 not yet run. Security review of MG-078 hook/settings diff pending (security-engineer, Sonnet, diff hunks only).

## 7. Exact next actions
1. Finish MG-078: skill routing section in `maghara-team-protocol`, compact `REGISTRY.md` + `docs/team/agent-skill-matrix.md` (trigger table), `maghara-lessons-protocol` + `TEMPLATE.md` (lesson classes, new fields), `CLAUDE.md` (routing, model policy, lessons, checkpoints), `docs/team/*` model policy + benchmark, statusline model warning.
2. Smoke tests: effective model of project settings; one cheap Haiku dispatch and check `agents.jsonl` `effective_model`.
3. Dispatch security-engineer (Sonnet) with the hunks of `team.mjs`, `lib.mjs`, `settings.json`; fix findings; then set MG-078 `verified` (verified_by security-engineer), commit and push (`git push origin main`, plain).
4. Classify queued lesson drafts (2 now; MG-077 draft is `new` or `none`); batch-curate with skills-engineer only at >= 5 or critical.
5. Before a fresh session: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 8. Unresolved decisions / blockers
- Owner: confirm resuming website work after MG-078. Business questions Q-01..Q-33 stay on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11.
- Global `~/.claude/settings.json` has `model: opus`; the project setting overrides it, we do not edit global settings (needs owner approval).
- Estimated Opus savings are NOT claimed until comparable tasks run; baseline reproducible with `node .claude/team/bin/team-status.mjs`.

## 9. Owner preferences (keep)
Talk to owner in Azerbaijani only; no routine approval prompts; short file-targeted agent prompts; verifiers get changed hunks only; tiered security verification (security-engineer only for auth/sessions/crypto, secrets, permissions/hooks/settings, new deps, DB grants, LLM surface); Team Lead pushes verified green work without asking (non-force); task `owned_paths` as inline lists; create task file before dispatch.

## 10. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs` · local run without Docker: archive §16.
