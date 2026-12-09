# MAĞARA — Session Handoff

> **Every new session reads this file first.** It is the single source of truth for project state. The Team Lead updates it after every milestone, at safe checkpoints, and before ending a session.
> Last updated: 2026-12-09 (session #4 start) · by Team Lead · checkpoint: CI on main red (4 causes: dependabot.yml format, api:check stub exit 1, backup image `groupadd backup` collision, OSV esbuild 0.18.20 via drizzle-kit) → MG-050 DONE (security-engineer PASS, LES-013 via MG-051). MG-049 DONE (security-engineer PASS after F1 RR last-Owner bypass fix + F2/F3; LES-014 via MG-052; test:pg 492/0, npm test 472/0, lint/typecheck/build/format green; drizzle generate no drift → esbuild override OK). Committed locally; push awaits owner approval, then watch CI. No agents running. Next: M1 task B (backend staff auth S1.1–S1.4 + staff:bootstrap/recover; verifier security-engineer). Backend notes from MG-049 verifier: last-Owner 23514 raised at COMMIT; staff Owner mutations in READ COMMITTED (RR → 25000); identity seed must run as migration owner.

## 1. Objective and scope
Production-ready Azerbaijani-language (AZN) e-commerce site for men's gifts and gift boxes: storefront, catalog, guided gift discovery, custom gift box builder, search, cart, checkout with sandbox online payment, delivery, customer accounts, orders and tracking, promotions, legal pages, and a full RBAC admin panel with audit log and real analytics.
Full owner brief (verbatim): [docs/product/owner-brief.md](docs/product/owner-brief.md).
**Out of scope until the owner explicitly authorizes it:** AI search, RAG, embeddings, vector search, LLM features. No paid services or deployment without owner approval.

## 2. Current phase
Phase 4 (Foundation, milestone M0) nearly closed: backend/DB/devops follow-ups verified or in final verification. Design revision 2 + IA additions APPROVED by owner (2026-12-09, MG-031 done). ADR-022 Accepted (MG-032). MG-020 frontend foundation implemented (security verification pending). All other M0 follow-ups done. Next: MG-020 verify → M0 QA close-out + local commit, then M1.

## 3. Technology stack
Accepted (ADR-001..014, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`, full texts in `docs/architecture/adr/`): modular monolith — Next.js 16.5.1 (App Router, REST `/api/v1`, no Server Actions) + React 19.3.1 + TypeScript 6.0.3 on Node 26; PostgreSQL 18 + Drizzle 0.45.4 (PGlite 0.6.2 for tests); Zod 4 contracts + OpenAPI; own DB sessions, argon2id, staff TOTP, RBAC, audit log; PaymentProvider interface with sandbox adapter; PG FTS + pg_trgm behind `CatalogSearch` (RAG seam); pg-boss jobs; local media + sharp; CSS Modules + design tokens + React Aria Components; next-intl (az); Vitest + Playwright (system Chrome) + axe + Lighthouse CI; Docker Compose (Caddy, app, postgres, backup) + GitHub Actions; money in integer qəpik.

## 4. Architecture overview
See `docs/architecture/overview.md` (components, data flow, RAG seam), `api-contracts.md`, `domain-model.md`, `repo-structure.md` (directory ownership map for `owned_paths`), `testing-strategy.md`, `deployment-strategy.md`. Milestones M0..M11 in `docs/product/backlog.md`.

## 5. Repository structure
```
.claude/            agent team: agents, skills, hooks, tasks (MG-NNN.md), team state
docs/team/          team operations, protocol, roster, sandbox proposal
docs/product/       owner brief, requirements, backlog, open business questions
docs/architecture/  architecture, ADRs, API contracts (pending)
docs/design/        design system and UX specs (pending)
HANDOFF.md          this file
```

## 6. Completed work
- MG-001..MG-010: agent team, skills, hooks, OS sandbox set up and validated (see `.claude/team/tasks/`).
- MG-011: owner brief stored; HANDOFF.md created; CLAUDE.md requires reading it.
- MG-012: requirements (`docs/product/requirements.md`), backlog M0..M11 (`backlog.md`), open questions Q-01..Q-30 with interim defaults (`open-questions.md`), architecture + 14 ADRs.
- MG-015: physical DB design `docs/architecture/database/` (+ADR-015). Security gaps G-1..G-17 pending DBA revision after MG-025.
- MG-016: `docs/security/` threat model, SEC-01..94, verification checklist, exceptions register.
- MG-017: 7 stack skills; MG-006 closed (skills-engineer on Sonnet).
- MG-018: Next.js scaffold, config, http baseline, health live, money/normalizeAz/slugifyAz (verified by code-reviewer).
- MG-013: design package in `docs/design/` (start at `docs/design/README.md`): "cave + ember" identity, tokens (`tokens.css` is the implementation source), IA, journeys, components, 19 page specs. Fonts Archivo + Source Serif 4 via `@fontsource-variable`. Open: ə/₼ glyph check, outlined logo SVG, native Azerbaijani copy review.

## 7. Work in progress
| Task | Owner | Status | What |
|---|---|---|---|
| MG-022 | team-lead | in_progress | sandbox OFF; allow-list of safe dev commands + hook resume-rebind fix (owner-approved 2026-12-09, hooks.test 415/415); security-engineer confirms final diff |
| MG-027 | software-architect | done 2026-12-09 | ADR-021 Accepted (DECISIONS.md, next ADR-022); EX-01..09 approved; implementation = backlog S10.3 (DBA/backend/frontend/QA lists in ADR-021) |
| MG-028 | database-administrator | done 2026-12-09 (code-reviewer; PG-only 5/5, db 38/38 on postgres:18); follow-up: ready.ts probe race + 42P01 mapping | migrator hardening done + schema docs G-1..G-17/ADR-017/020/021, grants.sql + verify-restore.sql drafts; open: media width regex vs JPEG fallback, consent purge mechanism, grants.sql → scripts/db, ownerRole wiring |
| MG-030 | devops-engineer | done 2026-12-09 (security-engineer) | test:pg real postgres:18 = 362/362 |
| MG-029 | backend-engineer | done 2026-12-09 (security-engineer, live next start 49/49) | follow-up LOW lint gaps: drizzle-orm/sql/sql deep import, template keys for execute/getBuiltinModule, $client, process.binding |
| MG-033 | database-administrator | done (code-reviewer) | ready probes, DB_OWNER_ROLE, db:grants + grant tests; follow-up MG-036 |
| MG-034 | devops-engineer | done (security-engineer PASS) | digests, ip_range, X-Now strip, CI grants; follow-up MG-037 |
| MG-036 | database-administrator | done (code-reviewer, test:pg 6/6) | flake root cause: concurrent GRANTs from parallel files on shared PG → vitest project `pg-shared-db` serial; grant tests hardened; mg_app idle-in-tx 15 s |
| MG-037 | devops-engineer | done (security-engineer PASS, test:pg 388/0) | db:grants in Dockerfile/compose migrate + CI e2e, CI guard removed, pin-digests covers ci.yml, 01-roles.sh 15 s |
| MG-040 | skills-engineer | done | LES-010 (concurrent GRANTs shared test DB), LES-011 (verify scripted edits before reporting) |
| MG-035 | skills-engineer | done | LES-008, LES-009 recorded; all lesson drafts processed |

| MG-041 | database-administrator | done (code-reviewer) | schema docs per ADR-022: en seed (M0b), translations per-field fallback, slug_registry, brands, sold_separately, age views (AND, fail closed), order attestation, shipment ID check; optional verify-restore check 14 tightening at M2 |

Remaining small follow-ups: media width regex vs JPEG fallback (architect); requirements.md NFR-09 (en at launch); backend LOW lint gaps (MG-029); seo-engineer confirms en route segments; optional guard for unlisted shared-DB test files (PG_SHARED_DB_FILES).
| MG-023 | ui-ux-designer | done 2026-12-09 | revision 2 approved by owner ("ümumi görünüş okdu") |
| MG-031 | ui-ux-designer | done — owner approved 2026-12-09 ("hələ ki okdu", revisit when products are ready) | boxes.html, 'Hədiyyələr' single-gifts tab, builder category tabs + brand/price filters, AZ|EN switcher, 18+ dialog — Playwright-checked, artifact republished (version 1796795103-2524) |
| MG-020 | frontend-engineer | changes_requested — /en 404 prefetch loop (see task file "Verifier findings") | M0 frontend foundation done: tokens, fontsource fonts, shells, next-intl az + /en, proxy nonce CSP; npm test 416/0, test:pg 429/0; deps next-intl 4.16.4, @fontsource-variable/archivo 5.3.1, source-serif-4 5.3.2 |
| MG-038 | ui-ux-designer | done | spec pass: no "Kataloq", az|en paths in IA (seo-engineer to confirm en segments later) |
| MG-039 | backend-engineer | done (code-reviewer) | `src/contracts/locales.ts` (client-safe LOCALES), normalizeEn/normalizeSearchText, formatMoney/formatDate locale; lesson candidate: verify scripted edits applied |
| MG-032 | software-architect | done (security-engineer) — ADR-022 Accepted | ADR-022 Proposed: next-intl as-needed (/en), translation tables + fallback, Brand + facets on GET /products, sold_separately, age_restricted + kill switch + checkout attestation; English in launch scope (~12–16 eng-days); Q-31..33 |

Done 2026-12-08: MG-019 (verified code-reviewer), MG-021 (LES-007), MG-024 (verified security-engineer), MG-025 (ADR-016..020 recorded), MG-026.
Follow-ups to open (from verifier reports in those task logs): DBA (G-1..G-17 incl. G-14, ADR-017 trigger/CHECK allowances, media constraints, grants/verify-restore SQL, migrator statement_timeout + MG-019 minors); backend (lint ban bypasses, eslint-disable restriction, serializeError header strip, PLACEHOLDER regex, bidi strip, ctx.db, 503 slug, ADMIN_ORIGIN gate, TOTP key id, customer lock clear SEC-26, server-only); devops (env drift #17, caddy static IP + /32 TRUSTED_PROXY_CIDRS, N-1 header wildcards, ADMIN_SITE_ADDRESS, media allowlist, restore-drill step 6, digest pins, test:pg); designer (copy items + page specs still light/arch). EX-08/EX-09 need owner decision.

## 8. Pending tasks (planned order)
1. Foundation: repo scaffold, Docker, CI, migrations, test tooling.
4. Implementation milestones (catalog → cart/checkout/payment → accounts/orders → admin → promotions/content/analytics).
5. QA, security, accessibility, performance, browser review; production readiness.

## 9. Known bugs and blockers
- Sandbox: **disabled** by owner order (2026-12-08, MG-022, `sandbox.enabled: false`). Guards that remain: permissions.deny (secrets), pre-bash hook, git push ask, owned_paths/state hooks. Writing task/state files via Bash is refused by the auto-mode classifier (bypasses hooks) → always use Edit/Write for `.claude/**`.
- Dotenv files are unreadable from Bash by design (and the pre-bash hook blocks commands that mention them); use Read/Write tools for the example env file.

## 10. Important decisions
- **Owner preference:** the outdated MG-014 mockup artifact was deleted at the owner's request. New design versions may be shown as a new private artifact once ready ("dizayn hazır olanda yeni artifakt göstərə bilərsən"); delete superseded artifacts.
- **Owner preference:** avoid routine approval prompts; only real decisions go to the owner.
- **Owner preference (2026-12-09):** verifier dispatches, security-engineer above all, carry only the changed regions: `git diff` hunks, or file:line ranges from the implementer's report, since untracked files have no diff. Never whole files or the full task history; the verifier reads surrounding code only when a hunk needs it. Implementers must list changed line ranges in their reports.
- **Owner preference (token economy, 2026-12-08):** do not paste full reviews/specs into agent prompts; point agents to the exact files/sections they need and tell them to read only those. Keep dispatch and resume messages short; prefer resuming an agent (SendMessage) over a fresh dispatch when it already has the context. Avoid unnecessary parallel agents.
- **Owner decisions 2026-12-08:** EX-08 accepted as temporary — customer 2FA will come later (add to backlog), not at launch. EX-09 rejected as stated — owner wants logs stored in the database because customer data will later be used to build sales models → architect task (consented analytics/event store vs. SEC-52 redaction, AZ personal-data law), verified by security-engineer.
- **Owner:** keep the Mac awake but let the display sleep (`caffeinate -ims` runs in background).
- **Owner directive (2026-12-08 evening):** work autonomously on everything until the owner's design comment (expected next day); write backend code; update HANDOFF frequently (owner asked every ~5 min → update at every agent event/checkpoint). ADR-021 answers: retention 30/180 d logs, 13 mo events, 3 y consent proof = accepted for now; customer data is for the owner's own models only (no third-party sharing/sale); owner will build models months after launch and is the analytics user; legal review the owner will arrange. Hook fix approved and applied 2026-12-09 → resuming agents (SendMessage) now keeps their task binding (only for agents bound after the fix).
- **Design (MG-023):** revision 2 published as private artifact https://claude.ai/artifact/LvUZ1wqU815nvZPDJ38RAj (slug a15508ac-1d92-4877-be13-46f69062666c). Owner will comment on 2026-12-09; MG-020 frontend waits for that.
- **Owner design feedback 2026-12-09:** overall look approved. Changes: "Hədiyyə qutuları" must list all boxes (not one); many categories (drinks, cigars, …) — in the builder, pick a category (e.g. cigars) with a side filter for brands + price; separate tab for single gifts; English version of the site will be needed (ADR-010 az-only → amend). Alcohol/tobacco → age gate + legal question for owner. In prompt-engineer → designer + architect tasks next.
- **MG-029:** security found HIGH (fails closed): defineRoute host gate used request.url host (server listen host in Next 16) → fix round dispatched.
- **Docker:** works directly (29.9.3) now that the sandbox is off.
- **Known hook gap (owner annoyed by it):** resuming a writing agent via SendMessage re-runs SubagentStart with no pending dispatch → `tasks: []` → every write asks the owner. Until fixed, do NOT resume implementers for write work; dispatch fresh with "Task: MG-NNN". Proposed fix (needs owner OK, guardrail change): persist agent_id→tasks and rebind on resume if the task is still open.
- ADR-016..020 accepted (DECISIONS.md, next ADR-021). ADR-001..014 accepted (see §3). Stack choice delegated to the Architect by the owner brief §4.
- Design identity "cave + ember" (MG-013).

## 11. Outstanding business requirements (owner input needed; site keeps these admin-configurable meanwhile)
Full list with interim defaults: [docs/product/open-questions.md](docs/product/open-questions.md) (Q-01..Q-30). Go-live blockers: Q-01 legal entity/contacts, Q-02 catalog content, Q-03 payment provider, Q-04 delivery, Q-05 returns, Q-06 VAT, Q-09 discovery steps, Q-12 fiscal receipts, Q-13 legal texts, Q-14 personal-data law, Q-16 hosting, Q-18 email sender, Q-19 domain. Summary: legal entity and contact details; category tree and gift-discovery filter order; payment provider; delivery methods, zones, prices; VAT; returns policy; guest checkout; stock reservation timing; discount types; admin roles; hosting budget/provider; SEO/performance targets.

## 12. Database and migration status
M0 migrations 0000–0002 (platform schema) with a custom migrator (advisory lock, tamper/role guards, statement_timeout handling). Full schema designed in `docs/architecture/database/schema.md` (G-1..G-17, ADR-017/020/021 applied; §20 index); M1+ tables are created by later milestone migrations. Draft `grants.sql` / `verify-restore.sql` (MG-033 turns grants into a script + PG grant tests).

## 13. Testing status
- `npm test` (PGlite): 433 passed, 13 skipped, 5 todo, 0 failed (after MG-020 fix; MG-045 adds shared time tests). `npm run test:pg` (disposable postgres:18 via Docker): 429 passed, 5 todo, 0 failed (2026-12-09, after MG-020). Vitest projects: `unit` + `pg-shared-db` (serial; keep `PG_SHARED_DB_FILES` in sync, LES-010).
- lint, typecheck, build green. Hook suite: 415/415.
- Browser: headless Chromium works now (sandbox off); Playwright 1.65.2 in scratchpad was used for mockup screenshots. Project e2e not set up yet (MG-020+).

## 14. Skill updates
LES-001..012 recorded (LES-012 Next 16.5.1 not-found shell endless prefetch; LES-010 concurrent GRANTs on shared test DB; LES-011 verify scripted edits; LES-007 bash set -e; LES-008 Next 16 request.url = listen host → gate on Host header; LES-009 pool session settings leak into migrator). Next LES-013. Candidate after ADR-021 implementation: pino redaction has no prefix wildcards. Curate via skills-engineer, then mark drafts processed in `.claude/team/state/lesson-drafts.json`.

## 15. Recent changes and commits
- `d38f685` team setup · `eab47b3` Phases 1–3 docs · next commit: M0 foundation (code + docs through MG-045), pushed to origin/main with owner approval 2026-12-09. Not committed on purpose: `hdr.json` (debug artifact) and `Learning.code-workspace` (owner's personal workspace).

## 16. Startup and test commands
- Install: `npm ci` · Lint: `npm run lint` · Types: `npm run typecheck` · Tests: `npm test` · Real PG: `npm run test:pg` · Build: `npm run build`
- Docker works directly (Docker Desktop). Runbook: `docs/runbooks/local-docker.md`
- Team status: `node .claude/team/bin/team-status.mjs` · Hook tests: `node .claude/hooks/test/hooks.test.mjs`
- Keep-awake: `caffeinate -ims` (display may sleep, system must not) — restart it in a new session while the team works.

## 17. Exact next steps (end of session #3, 2026-12-09 — no agents running)
1. Restart keep-awake `caffeinate -ims` if not running. Read this file; `node .claude/team/bin/team-status.mjs`.
2. DONE in session #3: MG-020 (LES-012), MG-042, MG-043, MG-044, MG-045, MG-046, MG-047 (M0 all gates green: lint, typecheck, npm test 433/0, test:pg 446/0, build, i18n:check, backup test-failure, not-found browser test), MG-048 (Dependabot PRs #1–#3 closed, semver-major ignored). Pushed to origin/main with owner approval (repo is private).
3. Check the first GitHub CI runs on main (`gh run list --branch main --workflow CI`): 853e1e3 and fc2415e were still running at handoff. If red → devops-engineer task (e.g. gitleaks needs `GITLEAKS_LICENSE`; the not-found browser test is skipped in CI because the test job runs before build).
4. M1 plan (prompt-engineer output in session #3): A **MG-049** DBA migration 0003 (task file ready, dispatch fresh "Task: MG-049") → B backend staff auth S1.1–S1.4 + `staff:bootstrap`/`staff:recover` CLIs (verifier security-engineer) → C backend customer auth S1.6–S1.9 (decide the local breached-password list source with security-engineer) → D frontend admin shell S1.5 + staff/customer login pages. Email = ADR-014. Verifiers get only changed hunks (owner rule, §10).
5. M0 gaps (LOW): `docker compose up` health (S0.8); axe/e2e not set up (`test:a11y`, `test:e2e` stubs — S0.10); clean `npm ci`.
6. MG-020 follow-ups (LOW): run the browser test after build in CI or move it to Playwright; debugPort reuse + fetch timeout in not-found-prefetch.test.ts; next.config.ts:15 HSTS comment; `agentRules: false`; runbook note on loopback HOSTNAME 307 loop.
7. MG-043 minors for the M-analytics migration: verify-restore consent_record trigger check; CI EXECUTE test scope; ALTER DEFAULT PRIVILEGES in public.
8. Small follow-ups: backend LOW lint gaps (MG-029); runbook: reverse proxy forwards original Host; seo-engineer confirms en route segments + empty-body 404 HTML; PG_SHARED_DB_FILES guard; MG-022 final security confirmation; vitest `server.deps.inline: ['next-intl']` lesson candidate.
9. Owner/legal open: Q-31 alcohol/tobacco licensing + age verification; legal review for ADR-021 and audit_log IP; Q-32 English content; Q-33 brands/box-only items. Untracked on purpose: `hdr.json`, `Learning.code-workspace`.
