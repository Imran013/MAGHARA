# MAĞARA — Session Handoff (compact current state)

> Read this first. History lives in `docs/archive/HANDOFF-2026-12-10-pre-optimization.md` (full pre-optimization handoff: completed work, decisions, test history, old next steps). Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Last updated: session #10 (2026-12-10) by Team Lead.

## 1. Product and stack (one paragraph)
Azerbaijani-language e-commerce site for men's gifts and gift boxes (owner brief: `docs/product/owner-brief.md`). Modular monolith: Next.js 16 App Router + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in tests), own DB sessions/argon2id/staff TOTP/RBAC, Vitest + Playwright + axe, Docker Compose + GitHub Actions. AI search/RAG is out of scope until the owner authorizes it. Architecture: `docs/architecture/overview.md`; backlog M0..M11: `docs/product/backlog.md`.

## 2. Current milestone
**Website work RESUMES in the next session (owner: "davam et" is enough to start).** Team cost reduction (MG-078) is done and pushed. Milestone M1 (identity and admin shell): DB 0003, staff auth, staff API, customer auth + pages done; **D2 admin shell + staff auth pages** is the next product item (`docs/design/pages/admin-shell.md`, `admin-patterns.md`, `admin-content-users-audit.md`). CI was green on `1a234b0`.

## 3. Active tasks
- **Done this session (session #9):** MG-077 (cursor canonical MAC, security PASS), MG-080 (admin shell + sign-in, QA static PASS), MG-081 (hook exception: main session may run `node --env-file=.env --import tsx scripts/db/(migrate|seed).ts`, exact command only, security PASS), MG-082 (staff invite `/admin/davet`, TOTP enrol, reset `/admin/sifre-berpasi`, security PASS). Owner verified the full flow in a browser: invite, password, sign-in, TOTP, shell all work.
- **MG-083 (done, session #10):** `/admin/istifadeciler`, `/admin/rollar`, `/admin/audit` + nav entries gated by permission; QA PASS incl. nav re-verification (845 tests, build ok); owner confirmed all OK in the browser; CI green on `2c3e065`. `/admin` dashboard is still a placeholder (design needs real order/sales data: wait for orders module, no mock numbers). Follow-ups: staff text search (API gap `q`), Azerbaijani labels for audit action codes, inline step-up (401 `two-factor-required`), audit actor filter by name, Playwright live run (needs dependency decision).
- **Session #11 (2026-12-10), M1 follow-ups done:** MG-085 (staff `q` search, audit `actorQ` gated on `customers.read` after security M-1, `/en` mail links, neutral already-verified state; security PASS) and MG-086 (staff search UI, audit labels + actor filter, inline step-up dialog, session-expiry dialog, real `/admin` home with permission-filtered shortcuts; QA PASS, static only) plus sidebar wordmark fix ("MAĞAR" + cave-A glyph). Owner told Team Lead NOT to start M2 until M1 is finished; M1 left: owner browser check of these screens; owner decisions on deps (TOTP QR, Playwright e2e+axe, jsdom component tests). Minor: staff search input does not resync on back/forward. MG-084 (M2 DB part 1) is `blocked`/cancelled with no code: resume only on owner go-ahead (spec: schema.md §4-5.3).
- **MG-022 (team-lead, in_progress):** long-lived guard-path owner task for settings/hooks edits; keep open.

## 4. Working state
Branch `main` at `2c3e065` (pushed, CI green). Uncommitted: `next-env.d.ts` (never commit), `hdr.json` and `Learning.code-workspace` (not ours). 2 lesson drafts queued (MG-077 new; MG-082 none); batch-curate at >= 5. Local dev: `.env` + PGlite in `.data/` exist; `next.config.ts` keeps PGlite external. Scripts do not load `.env`: use `node --env-file=.env ...` (staff:bootstrap needs the same, owner runs it). Hook exception trusts `scripts/db/**` and `src/db/**`: check `git diff scripts/db src/db` before use.

## 5. Model and routing policy (authoritative: `.claude/hooks/model-policy.json`; routing: Team Lead skill `maghara-model-routing`)
Team Lead Sonnet/medium. Defaults: Sonnet — architect, security, backend, AI (max Opus); DBA, DevOps, code-reviewer (fixed Sonnet). Haiku — frontend, UI/UX, QA, SEO (max Sonnet); skills, prompt, docs (fixed Haiku). Escalation = task front matter (`model_agent`, `model_to`, `escalation_reason`; Opus also `complexity: critical` + `opus_justification`). Hook enforces; max 5 dispatches per task+agent.

## 6. Verification and CI status
`node .claude/hooks/test/hooks.test.mjs` 618/0. Smoke: project settings give Sonnet main model (global `opus` overridden); QA dispatch ran on Haiku. Website suites last green at session #7 (npm test 798, test:pg 835, E2E 78/78). npm test 845 at `2c3e065`. Check CI: `gh run list --branch main --workflow CI --limit 3`.

## 7. Exact next actions (on "davam et")
1. `git status`; `gh run list --branch main --workflow CI --limit 3`; fix anything red (last pushed: `2c3e065`).
2. D2c done (MG-083, owner-verified). Next: M1 follow-ups below (small tasks), then the next milestone in `docs/product/backlog.md`; ask the owner which if unclear.
3. D2 follow-ups: session-expiry dialog (`/auth/me` `session.expiresAt`, extend via GET `/auth/me`); TOTP QR code (needs a dependency: owner/architect decision); Playwright e2e + axe (new dependency: owner decision; `test:e2e` is a stub, `tests/e2e/` absent); component tests need jsdom (dependency decision). Dashboard metrics (`/admin` is a placeholder). One combined ui-ux-designer visual pass over customer auth pages + admin.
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
