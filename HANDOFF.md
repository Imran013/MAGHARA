# MAĞARA — Session Handoff (compact current state)

> Read first. History: `docs/archive/` (full pre-M10 handoff: `handoff-2026-12-17-m9.md`), `git log`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Updated 2026-12-17 (M9 done).

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in dev/tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. Architecture: `docs/architecture/overview.md`; milestones: `docs/product/backlog.md`.

## 2. Current state: M9 done, M10 next
M0-M2, M4-M9 done. M3 (search as RAG) deferred by owner until the real catalog exists. Remaining: M10 Analytics, M11 Production readiness, M3.

## 3. Next steps (exact)
**M10 Analytics** (S10.1 metrics queries with hand-computed fixtures; S10.2 dashboard + CSV export `analytics.export`; S10.3 DB log store and consented customer events, ADR-021, needs `security-engineer` and real-PG grant tests). Then M11 (security test, Lighthouse/perf, a11y/cross-browser, backup drill, runbooks, go-live checklist).

**M9 done (MG-218..223).** Schema 0025/0026 (pages, home blocks, nav, `site_settings`; six footer pages seeded as az drafts "draft - not legal text"), public content and admin APIs (stale version = 412), Markdown to safe AST, sitemap index az/en, robots, canonical/noindex helpers, Organization JSON-LD in the locale layout, storefront blocks/CMS/nav/footer/404/500, admin screens `/admin/sehifeler`, `ana-sehife`, `naviqasiya`, `ayarlar`. QA PASS all; security PASS on API (MG-219); seo-engineer PASS on MG-220 (cannot be `verified_by`, hook). Lessons LES-053, LES-054 recorded; MG-219 covered by LES-026.
Open LOWs: no live Markdown preview in admin (parser server-only); collection block `productIds` ignored (no id filter in product API); pages force-dynamic so cache tags unused; seeded pages noindex until an editor clears it; no logo setting; "page created" notice lost on redirect; no `content.read` permission (reads need `content.write`); Lighthouse SEO >= 95 not measured (no lighthouse in repo; do in M11 S11.2); robots lists `/sifaris-axtar`/`/hesab` that may not exist (harmless).

Earlier open items (details in the archive): M8 LOWs (reserve on released order, min-order message reveals code, list lacks usage counts); M7 (export 50k cap truncates silently, step-up retry untested, smtp mailer is a stub until M11, MG-186 login race lesson unwritten); M6 live-provider notes (idempotency keys, capture >5 min after refund, production needs a real provider, Q-03); phone testing emulation only (`tests/e2e/mobile/`), owner to check on a real phone; lesson backfill pending (MG-032, 054, 055, 057, 058, MG-049 F3, MG-114, 151, 188, 190); owner review of new UI and AZ copy; COD disabled (Q-21); delivery interim courier/Baku/0.00 [DEMO] (Q-04); no pg-boss (in-process timers); MG-089, MG-114 open. Owner UI rule: no text underlines anywhere.

Owner intent: DB holds logs, audit and customer data for the owner's own future models; covered by ADR-021, keep consent gating and erasure in new customer-data tables. DBeaver needs real PostgreSQL (`compose.dev.yaml`); PGlite has no port.

Local run: `npm run dev` (no `-H`), PGlite in `.data/`; site `http://localhost:3000`, admin `http://admin.localhost:3000/admin/giris`. `staff:recover` for a lost password.

## 4. Working state
`main` has uncommitted M9 work until committed (see git status). `next-env.d.ts` flips: `git restore`, never commit. **Owner: do NOT use Opus for any agent**; agent reports max ~120 words. Push only as plain standalone `git push` (chained commands trigger a prompt hook); no force. Never import tests from `src`. Register admin route factories in `tests/integration/staff/admin-route-declarations.test.ts` and `tests/helpers/staff.ts`. Subagents cannot edit guard paths or task files; Team Lead edits task files with Write/Edit; bugfix tasks need `lesson_class`; `security_risk` is `low|standard|critical`. e2e uses port 3100: one e2e/dev server at a time. Agents run the FULL `npm test` before reporting; new server modules need `import 'server-only'`; tell agents to run prettier only on owned paths and to build in ordered steps (a frontend agent hit the 60-turn limit; resume with SendMessage). Known load flakes: `lint-bans`, `lint-boundaries` timeouts (pass alone). Before ending: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 5. Model and routing policy
19 roles; skills per `.claude/hooks/skill-policy.json`. Lead Sonnet/medium. Five dispatches per task/role. `maxTurns` 60. Frontend/UX: `ui-ux-pro-max`, `unslop`. `verified_by` only qa, mobile-qa, code-reviewer or security engineer.

## 6. Blockers and decisions
- Q-01..Q-33 on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11.
- Cursor scope: gift-box promo surface and nav tabs.
- Global `~/.claude/settings.json` has `model: opus`; project overrides; do not edit. Never read or write `.env`.

## 7. Owner preferences (keep)
Real agents for implementation and independent QA (always a task file). Fewer agent calls; short file-targeted prompts; verifiers get changed hunks only; security-engineer only for risk areas; no re-verify after LOW fixes; push verified green work (non-force) without asking; inline `owned_paths`; stay on plan. Suggest `/clear` often.

## 8. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run test:e2e` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs`.
