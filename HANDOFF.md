# MAĞARA — Session Handoff

> **Every new session reads this file first.** It is the single source of truth for project state. The Team Lead updates it after every milestone, at safe checkpoints, and before ending a session.
> **Session #5 (2026-12-09 21:15 local):** MG-053 backend first pass was actually complete (in_review per agent log); re-dispatched only for runbook docker line + full gates. MG-054 fix round edits were in tree; devops re-dispatched to finish + ADR-018:23 + verify staff CLI in migrate image. Both running in parallel (MG-053 owned_paths narrowed to docs/runbooks/staff-accounts.md). Next: security-engineer verifies each (hunks only), then commit. 21:20 — MG-053 backend done (gates green; npm test 569/0, test:pg 593/0; one unreproduced intermittent failure in the first npm test run → QA follow-up) → security-engineer verifying MG-053. MG-054 devops still running. 21:35 — MG-053 DONE (security PASS). MG-054 devops done (Trivy clean, migrate+bootstrap work, `-e ADMIN_ORIGIN` added) → security re-verifying; then skills-engineer lesson (draft in MG-054 log). MG-055 (backend: SEC-23 breached list, strict TRUSTED_PROXY_CIDRS, runbook 8/42, IPv6 ipPrefix) dispatched. Later: architect on Owner-email lockout DoS (LOW, design); QA rerun npm test for intermittent failure. 21:45 — MG-054 DONE (security PASS, LES-015 via MG-056, doc drift cleaned). Waiting on MG-055 backend → security verify → commit all (MG-053/054/055/056) → ask owner before push → watch CI. 22:00 — MG-055 DONE (security PASS). MG-053..056 all done; committed locally (not pushed; owner asked). Follow-ups: runbook staff-accounts.md:20 mention common-password list (fold into M1 B2); common-passwords JSON eager-loaded via shared barrel (INFO); invite UI must map `custom` (zod too_short/too_long) + named codes (frontend note); architect: Owner-email lockout DoS (LOW design); QA rerun for intermittent npm test failure (repo-structure boundary test). Next M1: B2 (roles CRUD, invite/disable/reset 2FA/change role, audit viewer, admin route enumeration test, staff password reset S1.3). 22:10 — e4e1ff2 pushed (owner OK), CI watching. MG-057 (M1 B2) dispatched to backend. Owner said they will answer the open business questions → list Q-01..Q-33 sent to owner in Azerbaijani; record answers in open-questions.md "Answered" + DECISIONS.md when they arrive. 22:40 — owner: no answers, use all interim defaults (recorded). CI on e4e1ff2: all green except gitleaks false positive on common-passwords.json → MG-058 DONE (`.gitleaks.toml` single-path `[allowlist]`, GITLEAKS_VERSION 8.30.1 pinned; LES-016 via MG-059). Uncommitted: MG-058 files + decision docs; commit together with MG-057 (backend still running), then ask owner before push.
> Last updated: 2026-12-09 (end of session #4, owner usage limit) · by Team Lead · checkpoint: a72ba26 pushed (MG-049 M1 migration 0003, MG-050 CI fixes). Two agents were still running at handoff and are stopped with the session: MG-053 backend (M1 B1 staff auth, uncommitted partial work in tree) and MG-054 devops (Trivy image fixes, Dockerfile modified). See §17.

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

| MG-049 | database-administrator | done (security-engineer; LES-014) | migration 0003 identity, staff RBAC, auth_tokens, audit_log append-only, seed 28 perms + 5 roles; pushed a72ba26 |
| MG-050 | devops-engineer | done (security-engineer; LES-013) | red CI fixes; pushed a72ba26 |
| MG-051, MG-052 | skills-engineer | done | LES-013, LES-014 |
| MG-053 | backend-engineer | done (security-engineer) | M1 B1 staff auth core + staff:bootstrap/recover CLIs |
| MG-054 | devops-engineer | done (security-engineer; LES-015) | Trivy clean: apt upgrade, npm removed from runtime+migrate, migrate CMD node-only |
| MG-055 | backend-engineer | done (security-engineer) | SEC-23 common-password list (SecLists 100k, MIT), strict TRUSTED_PROXY_CIDRS, runbook, IPv6 ipPrefix |
| MG-056 | skills-engineer | done | LES-015 |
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
- **Owner authorization 2026-12-09 (MG-060):** Team Lead pushes verified, gate-green work to origin/main **without asking** (non-force; subagents never push), watches CI, reports after. Hook: subagent asks → deny; `rm -rf` of regenerable build/cache dirs allowed; every hook ask logged as `hook_ask` in events.jsonl (review to tune). settings.json `ask` removed; small read-only/local-git allowlist added. Still owner-only: secrets, destructive ops, force push, production/infra, paid services, global ~/.claude.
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
**Owner decision 2026-12-09:** no answers yet — build with all interim defaults as the working baseline; do not re-ask until pre-production (M11), then re-ask every Go-live row (recorded in open-questions.md "Answered" + DECISIONS.md).
Full list with interim defaults: [docs/product/open-questions.md](docs/product/open-questions.md) (Q-01..Q-30). Go-live blockers: Q-01 legal entity/contacts, Q-02 catalog content, Q-03 payment provider, Q-04 delivery, Q-05 returns, Q-06 VAT, Q-09 discovery steps, Q-12 fiscal receipts, Q-13 legal texts, Q-14 personal-data law, Q-16 hosting, Q-18 email sender, Q-19 domain. Summary: legal entity and contact details; category tree and gift-discovery filter order; payment provider; delivery methods, zones, prices; VAT; returns policy; guest checkout; stock reservation timing; discount types; admin roles; hosting budget/provider; SEO/performance targets.

## 12. Database and migration status
M0 migrations 0000–0002 (platform schema) with a custom migrator (advisory lock, tamper/role guards, statement_timeout handling). Full schema designed in `docs/architecture/database/schema.md` (G-1..G-17, ADR-017/020/021 applied; §20 index); M1+ tables are created by later milestone migrations. Draft `grants.sql` / `verify-restore.sql` (MG-033 turns grants into a script + PG grant tests).

## 13. Testing status
- Session #4 (a72ba26): `npm test` 472 passed/20 skipped/4 todo; `test:pg` 492 passed/4 todo; lint, typecheck, build, format:check green; GitHub CI green except Trivy app image.
- `npm test` (PGlite): 433 passed, 13 skipped, 5 todo, 0 failed (after MG-020 fix; MG-045 adds shared time tests). `npm run test:pg` (disposable postgres:18 via Docker): 429 passed, 5 todo, 0 failed (2026-12-09, after MG-020). Vitest projects: `unit` + `pg-shared-db` (serial; keep `PG_SHARED_DB_FILES` in sync, LES-010).
- lint, typecheck, build green. Hook suite: 415/415.
- Browser: headless Chromium works now (sandbox off); Playwright 1.65.2 in scratchpad was used for mockup screenshots. Project e2e not set up yet (MG-020+).

## 14. Skill updates
LES-001..014 recorded (LES-014 deferred last-Owner guard must refuse REPEATABLE READ; LES-013 red CI: base-image user collision, exit-1 stubs, transitive dev advisory override; LES-012 Next 16.5.1 not-found shell endless prefetch; LES-010 concurrent GRANTs on shared test DB; LES-011 verify scripted edits; LES-007 bash set -e; LES-008 Next 16 request.url = listen host → gate on Host header; LES-009 pool session settings leak into migrator). Next LES-015. Candidate after ADR-021 implementation: pino redaction has no prefix wildcards. Curate via skills-engineer, then mark drafts processed in `.claude/team/state/lesson-drafts.json`.

## 15. Recent changes and commits
- `a72ba26` (session #4, pushed with owner approval): migration 0003 identity/RBAC/audit (MG-049), CI fixes (MG-050), LES-013/014 (MG-051/052). CI on a72ba26: all green except Docker image Trivy → MG-054.
- `d38f685` team setup · `eab47b3` Phases 1–3 docs · next commit: M0 foundation (code + docs through MG-045), pushed to origin/main with owner approval 2026-12-09. Not committed on purpose: `hdr.json` (debug artifact) and `Learning.code-workspace` (owner's personal workspace).

## 16. Startup and test commands
- Install: `npm ci` · Lint: `npm run lint` · Types: `npm run typecheck` · Tests: `npm test` · Real PG: `npm run test:pg` · Build: `npm run build`
- Docker works directly (Docker Desktop). Runbook: `docs/runbooks/local-docker.md`
- Team status: `node .claude/team/bin/team-status.mjs` · Hook tests: `node .claude/hooks/test/hooks.test.mjs`
- Keep-awake: `caffeinate -ims` (display may sleep, system must not) — restart it in a new session while the team works.

## 17. Exact next steps (end of session #4, 2026-12-09)
1. Restart `caffeinate -ims`. Read this file; `node .claude/team/bin/team-status.mjs`; `git status`.
2. **MG-053** (backend-engineer, M1 B1 staff auth core + staff:bootstrap/recover CLIs, verifier security-engineer) was interrupted mid-work. Uncommitted files: src/server/{context.ts,http/*,shared/errors.ts}, new src/server/{staff,audit,ratelimit,admin-api}/, src/app/api/v1/, src/contracts/staff-auth.ts, scripts/staff/, tests/helpers/staff.ts, tests/integration/staff/, package.json/lock (new deps @node-rs/argon2, @oslojs/otp). Dispatch fresh "Task: MG-053" telling the agent to continue from the existing partial work (inspect git status/diff first), finish, run all gates. Then security-engineer verifies changed hunks only.
3. **MG-054** (devops-engineer, Trivy HIGH in app image: Debian base OS CVEs + bundled npm tar 7.5.22; fix = bump NODE_IMAGE digest / apt upgrade + remove npm from runtime) was interrupted; Dockerfile already modified. Dispatch fresh "Task: MG-054" to continue; verifier security-engineer; bugfix → lesson via skills-engineer before done.
4. After both verified: commit, ask owner before push, watch CI (`gh run list --branch main --workflow CI`).
5. Next M1 tasks: B2 (new task: roles CRUD, invite/disable/reset 2FA/change role, audit viewer, admin route permission enumeration test; backend, verifier security-engineer) → C customer auth S1.6–S1.9 (decide local breached-password list with security-engineer) → D frontend admin shell S1.5 + staff/customer login pages. Backend notes from MG-049: last-Owner 23514 at COMMIT; staff Owner mutations READ COMMITTED (RR → 25000); identity seed runs as migration owner.
6. Info follow-ups: esbuild override exact pin (revisit on esbuild bumps, MG-050); app + backup containers share uid 10001 (later hardening); trigger functions REVOKE EXECUTE FROM PUBLIC planned in analytics migration.
7. Older follow-ups still open: M0 gaps (docker compose up health S0.8, e2e/axe S0.10); MG-020 LOW items; MG-043 minors; backend LOW lint gaps (MG-029); seo-engineer en segments; PG_SHARED_DB_FILES guard; MG-022 final security confirmation.
8. Owner/legal open: Q-31 alcohol/tobacco licensing + age verification; legal review ADR-021 and audit_log IP; Q-32 English content; Q-33 brands/box-only items. Untracked on purpose: `hdr.json`, `Learning.code-workspace`.
9. Owner asked (session #4) how to run the site locally with npm: answer given (npm ci → .env from example + gen-secrets → compose.dev.yaml db → export DATABASE_URL as mg_owner + APP_ENV=development → db:migrate/grants/seed → npm run dev). Not yet verified end-to-end by the team; consider a runbook section + script (db scripts do not load .env).
