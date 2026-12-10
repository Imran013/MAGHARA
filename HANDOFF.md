# MAĞARA — Session Handoff (compact current state)

> Read this first. History lives in `docs/archive/HANDOFF-2026-12-10-pre-optimization.md` (full pre-optimization handoff: completed work, decisions, test history, old next steps). Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Last updated: session #8 (2026-12-10) by Team Lead.

## 1. Product and stack (one paragraph)
Azerbaijani-language e-commerce site for men's gifts and gift boxes (owner brief: `docs/product/owner-brief.md`). Modular monolith: Next.js 16 App Router + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in tests), own DB sessions/argon2id/staff TOTP/RBAC, Vitest + Playwright + axe, Docker Compose + GitHub Actions. AI search/RAG is out of scope until the owner authorizes it. Architecture: `docs/architecture/overview.md`; backlog M0..M11: `docs/product/backlog.md`.

## 2. Current milestone
**Website work RESUMES in the next session (owner: "davam et" is enough to start).** Team cost reduction (MG-078) is done and pushed. Milestone M1 (identity and admin shell): DB 0003, staff auth, staff API, customer auth + pages done; **D2 admin shell + staff auth pages** is the next product item (`docs/design/pages/admin-shell.md`, `admin-patterns.md`, `admin-content-users-audit.md`). CI was green on `1a234b0`.

## 3. Active tasks
- **MG-078 done** (verified_by security-engineer; 3 LOW findings fixed). MG-079 smoke test done (QA ran on Haiku, `effective_model: haiku`).
- **MG-077 (backend-engineer, in_progress, paused):** flaky forged-cursor test fix; uncommitted edits in `src/server/shared/cursor.ts`, `tests/integration/staff/*`. Needs a verifier (security-engineer, small diff) before commit.
- **MG-022 (team-lead, in_progress):** long-lived guard-path owner task for settings/hooks edits; keep open.

## 4. Working state
Branch `main` at `1cfeaf7` (pushed; CI not yet checked). Uncommitted: MG-077 files, `next-env.d.ts` (never commit), `hdr.json` and `Learning.code-workspace` (not ours). 1 lesson draft queued (MG-077); classify with `lesson_class`, batch-curate at >= 5.

## 5. Model and routing policy (authoritative: `.claude/hooks/model-policy.json`; routing: Team Lead skill `maghara-model-routing`)
Team Lead Sonnet/medium. Defaults: Sonnet — architect, security, backend, AI (max Opus); DBA, DevOps, code-reviewer (fixed Sonnet). Haiku — frontend, UI/UX, QA, SEO (max Sonnet); skills, prompt, docs (fixed Haiku). Escalation = task front matter (`model_agent`, `model_to`, `escalation_reason`; Opus also `complexity: critical` + `opus_justification`). Hook enforces; max 5 dispatches per task+agent.

## 6. Verification and CI status
`node .claude/hooks/test/hooks.test.mjs` 618/0. Smoke: project settings give Sonnet main model (global `opus` overridden); QA dispatch ran on Haiku. Website suites last green at session #7 (npm test 798, test:pg 835, E2E 78/78). Check CI for `1cfeaf7`: `gh run list --branch main --workflow CI --limit 3`.

## 7. Exact next actions (on "davam et")
1. `git status`; `gh run list --branch main --workflow CI --limit 3`; fix anything red (last pushed: `475d821`).
2. MG-077: dispatch security-engineer (Sonnet) with the diff of `src/server/shared/cursor.ts` + `tests/integration/staff/*` only; if PASS, classify the lesson (`lesson_class`), commit, push.
3. M1 D2 via new task file(s): frontend (Haiku default; escalate to Sonnet only on evidence) builds admin shell + staff login/TOTP/invite `/admin/davet`/reset `/admin/sifre-berpasi` + staff/roles/audit screens on the MG-057 API; verifiers qa-engineer; security-engineer only for the auth surface. Load skills per `docs/team/agent-skill-matrix.md`.
4. Small M1 follow-ups (archive §17a): mail links honour locale; resend-verification; neutral state after used verify link.
5. After a few comparable tasks: `node .claude/team/bin/team-status.mjs --since 2026-12-10` to measure cost.
6. Before ending a session: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 8. Unresolved decisions / blockers
- Business questions Q-01..Q-33 stay on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11.
- Global `~/.claude/settings.json` has `model: opus`; the project setting overrides it, we do not edit global settings (needs owner approval).
- Estimated Opus savings are NOT claimed until comparable tasks run; baseline reproducible with `node .claude/team/bin/team-status.mjs`.

## 9. Owner preferences (keep)
Talk to owner in Azerbaijani only; no routine approval prompts; short file-targeted agent prompts; verifiers get changed hunks only; tiered security verification (security-engineer only for auth/sessions/crypto, secrets, permissions/hooks/settings, new deps, DB grants, LLM surface); Team Lead pushes verified green work without asking (non-force); task `owned_paths` as inline lists; create task file before dispatch.

## 10. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs` · local run without Docker: archive §16.
