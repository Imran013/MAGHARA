# MAĞARA — Session Handoff

> **Every new session reads this file first.** It is the single source of truth for project state. The Team Lead updates it after every milestone, at safe checkpoints, and before ending a session.
> **Session #6 checkpoint (2026-12-10 ~09:45):** pushed e59d6aa (MG-061 M1 C customer auth + MG-063/065 migration 0004, all security-verified), 36f9f20 (MG-066 graphify + MG-067 ponytail, verified), b1a8d74 (HANDOFF reword: CI gitleaks generic-api-key false positive on "Trivy/gitleaks" in e59d6aa). CI on b1a8d74 running at checkpoint. MG-068 (LES-019/020) and MG-069 (graphify hardening) verified, committed next. Owner-approved: .mcp.json, settings enabledMcpjsonServers + PR-tool deny + read-only graphify allow rules, .git/hooks/post-commit (code-only graph refresh; NOT versioned — reinstall via `cp tools/graphify/post-commit .git/hooks/`). Fresh clone: `tools/graphify/setup.sh && tools/graphify/graphify.sh build`. **Owner policy 2026-12-10 (tiered verification):** security-engineer only for auth/sessions/crypto, secrets, permissions/settings/hooks, new deps/third-party tools, DB grants, LLM surface; no re-verify after LOW/INFO fixes with exact fix (Team Lead checks diff); lesson/doc/text-only → Team Lead; other code/tests → code-reviewer or qa-engineer. Open follow-ups: hook guard so edits to tools/graphify/** and .mcp.json need security review (MG-066 LOW-4, Team Lead hook task); `env -C` findCmd (MG-060); MG-065 DB LOWs (§17.6); then backend consent-write task (§17.4) and M1 D frontend (§17.4b).
> **Session #6 earlier (2026-12-10 ~05:05):** CI green on eb14933 (run 48389094368). Session #5's last dispatches never started; re-dispatched MG-061 backend fix round (SEC-26 spike event, timing tests, per-realm argon2 slots, neutral mail greeting, verify non-active → false) and MG-063 security verify in parallel. MG-063 VERIFIED (security-engineer); its LOWs → MG-065 (DBA amends uncommitted 0004: server-set recorded_at, non-owner DELETE test, REVOKE PUBLIC EXECUTE old trigger fns), running. New owner request: install graphify (Graphify-Labs/graphify, Apache-2.0) repo-scoped for agents → MG-066 (skills-engineer vet → security verdict → install → verify), Phase 1 vet running. Commit MG-061+063+065 together after verifies.
> Update ~06:00: MG-066 security verdict = approve with conditions C1–C10 (task Log); Phase 3 install running (guardrail writes .mcp.json / settings.json / .git/hooks prepared under tools/graphify/APPLY.md, **owner approval asked, pending**). Owner: graphify fully functional but additive only (never replace our skills). MG-061: 5 findings resolved; fix round 2 (name greeting only for verified emails) running. MG-065 security verify running. New owner request: install ponytail (DietrichGebert/ponytail, MIT) same pipeline/constraints → MG-067 Phase 1 vet running.
> Last updated: end of session #5 (owner usage limit) · by Team Lead · checkpoint: 969149d pushed (M1 B1 + B2 staff auth/admin API, Trivy and secret-scanner CI fixes). Running at checkpoint: MG-060 security re-verify (hooks/settings, uncommitted), MG-061 backend (M1 C customer auth). CI run 48378976299 on 969149d: ALL GREEN (incl. gitleaks). MG-060 fix round 2 (whole-command allowlists for push and rm; hooks.test 514/0) in security re-verify. MG-061 (M1 C customer auth) implemented, gates green (npm test 736/0, test:pg 768/0), uncommitted, queued for security-engineer after MG-060. MG-063 (DBA: migration 0004 consent_record + customers.terms_version + operator_password_reset purpose) running; afterwards backend switches to new table/purpose. See §17.

## 1. Objective and scope
Production-ready Azerbaijani-language (AZN) e-commerce site for men's gifts and gift boxes: storefront, catalog, guided gift discovery, custom gift box builder, search, cart, checkout with sandbox online payment, delivery, customer accounts, orders and tracking, promotions, legal pages, and a full RBAC admin panel with audit log and real analytics.
Full owner brief (verbatim): [docs/product/owner-brief.md](docs/product/owner-brief.md).
**Out of scope until the owner explicitly authorizes it:** AI search, RAG, embeddings, vector search, LLM features. No paid services or deployment without owner approval.

## 2. Current phase
Milestone **M1 (Identity and admin shell)** in progress. M0 foundation done (open small gaps in §17). M1: A DB migration 0003 ✅ (MG-049) · B1 staff auth ✅ (MG-053/055) · B2 staff management API ✅ (MG-057) · C customer auth 🔄 (MG-061) · D admin shell + login pages ⏳. Owner decision 2026-12-09: build with interim business defaults (§11).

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
| MG-057 | backend-engineer | done (security-engineer; LES-017) | M1 B2: roles CRUD + escalation guard, staff invite/disable/enable/unlock/reset-2fa/role change, staff password reset (TOTP required; operator link via `staff:recover --issue-reset-link`), audit viewer, Mailer port, idempotency, route enumeration test |
| MG-058 | devops-engineer | done (security-engineer; LES-016) | gitleaks false positive: `.gitleaks.toml` single-file `[allowlist]`, GITLEAKS_VERSION 8.30.1 |
| MG-059, MG-062 | skills-engineer | done | LES-016, LES-017 |
| MG-060 | team-lead | done (security-engineer, 3 rounds) — committed + pushed eb14933 | approval-prompt reduction: whole-command allowlists for plain push + regenerable rm, hook_ask logging; LOW follow-up: `env -C` not seen by findCmd |
| MG-061 | backend-engineer | in_review — implemented, UNCOMMITTED, security verify not started | M1 C customer auth: 9 `/api/v1/auth/*` routes, shared auth primitives extracted from staff, `auth: 'customer'`, `__Host-mg_session` (Lax, idle 30 d/abs 90 d); mail paths `/hesab/tesdiq#t=`, `/hesab/sifre-berpasi#t=`, `/hesab/daxil-ol`; npm test 736/0, test:pg 768/0 |
| MG-063 | database-administrator | in_review — implemented, UNCOMMITTED, security verify not started | migration 0004: consent_record (+guard trigger), customers.terms_version, auth_tokens purpose `operator_password_reset` (staff-only); npm test 753/0, test:pg 788/0 (with MG-061 in tree) |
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
Migrations 0000–0002 (M0 platform schema) + 0003 (M1 identity: staff/customers, RBAC 28 perms + 5 roles, auth_tokens with closed purpose set, append-only audit_log; MG-049) with a custom migrator (advisory lock, tamper/role guards, statement_timeout handling). Full schema designed in `docs/architecture/database/schema.md` (G-1..G-17, ADR-017/020/021 applied; §20 index); M1+ tables are created by later milestone migrations. Draft `grants.sql` / `verify-restore.sql` (MG-033 turns grants into a script + PG grant tests).

## 13. Testing status
- Session #5 (969149d): `npm test` 670 passed/28 skipped/4 todo; `test:pg` 698 passed/4 todo; lint, typecheck, build, format:check green. Hook suite 475/475 (with uncommitted MG-060). CI on e4e1ff2: all green except gitleaks (fixed by MG-058); CI on 969149d pending at checkpoint.
- One unreproduced intermittent `npm test` failure (repo-structure boundary test) seen once in MG-053 → QA rerun follow-up.
- Vitest projects: `unit` + `pg-shared-db` (serial; keep `PG_SHARED_DB_FILES` in sync, LES-010). E2E (Playwright + axe) runs in CI; local e2e setup still thin.

## 14. Skill updates
LES-001..017 recorded. New this session: LES-015 removing a tool from an image breaks its callers (grep compose/scripts/docs/ADRs); LES-016 pin + test scanner config against the exact CI scanner version (gitleaks-action defaults to 8.24.3); LES-017 password reset must never complete on an emailed token alone. Next LES-018. Pending draft after MG-060 verify: allow rules for destructive commands must check the raw shell word (braces, globs+.., substitutions, cd, symlinks). Curate via skills-engineer, then mark drafts processed in `.claude/team/state/lesson-drafts.json`.

## 15. Recent changes and commits
- `969149d` (session #5, pushed under owner standing authorization): M1 B2 staff management API (MG-057), gitleaks fix (MG-058), LES-016/017, owner interim-defaults decision.
- `e4e1ff2` (session #5, pushed with owner approval): M1 B1 staff auth + CLIs (MG-053), SEC-23 common-password list etc. (MG-055), Trivy image fixes (MG-054), LES-015.
- `a72ba26` (session #4): migration 0003 identity/RBAC/audit (MG-049), CI fixes (MG-050).
- Not committed on purpose: `hdr.json` (debug artifact), `Learning.code-workspace` (owner's), `next-env.d.ts` (flips between dev/build).

## 16. Startup and test commands
- Install: `npm ci` · Lint: `npm run lint` · Types: `npm run typecheck` · Tests: `npm test` · Real PG: `npm run test:pg` · Build: `npm run build`
- Docker works directly (Docker Desktop). Runbook: `docs/runbooks/local-docker.md`
- Team status: `node .claude/team/bin/team-status.mjs` · Hook tests: `node .claude/hooks/test/hooks.test.mjs`
- Keep-awake: `caffeinate -ims` (display may sleep, system must not) — restart it in a new session while the team works.

## 17. Exact next steps (session #5 end, owner usage limit, 2026-12-10 ~00:00)
1. New session: restart `caffeinate -ims`; read this file; `node .claude/team/bin/team-status.mjs`; `git status`; `gh run list --branch main --workflow CI --limit 3` (check run 48378976299 on 969149d; fix anything red).
2. **MG-060** done, pushed `eb14933`. Lesson LES-018 via MG-064 (skills-engineer, was running). Follow-up LOW: `env -C <dir>` wrapper not recognised by findCmd (Team Lead hook task).
3. **MG-061** (M1 C, uncommitted) security verify was RUNNING at last checkpoint; **MG-063** (migration 0004, uncommitted) next: dispatch security-engineer one after another (same agent type sequentially), hunk lists are in each task's Log. Then commit + push both.
4. After MG-063 verified: backend task — insert `consent_record` rows (terms/marketing_email) in the registration tx with notice_version, set `customers.terms_version`, switch operator reset tokens to purpose `operator_password_reset` (accept legacy `OP-` during transition or drop it). Remaining DB follow-up: REVOKE EXECUTE FROM PUBLIC on older trigger functions (analytics migration).
4b. Then **M1 D**: frontend admin shell (S1.5) + staff login/TOTP/invite `/admin/davet`/reset `/admin/sifre-berpasi` + customer login `/hesab/daxil-ol`, register, verify `/hesab/tesdiq`, reset `/hesab/sifre-berpasi`; map zod `custom` + named error codes; verifiers qa-engineer + security-engineer; ui-ux-designer visual check.
5. Push policy (owner, 2026-12-09): Team Lead pushes verified, gate-green work without asking (non-force), watches CI, reports after.
6. Follow-ups (session #6): MG-065 LOWs → pg-only.test.ts non-owner DELETE test: commit GRANT inside try; `ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` (+ per schema) before analytics migration + test over prosecdef fns; consent inserts read id/recorded_at via RETURNING. Older: distinct DB purpose `operator_password_reset` (next identity migration); architect: Owner-email lockout DoS (LOW design); QA rerun for intermittent npm test failure; common-passwords JSON eager-loaded via barrel (INFO); esbuild override pin (MG-050); app+backup share uid 10001; trigger functions REVOKE EXECUTE FROM PUBLIC (analytics migration); 2 synthetic curl-auth fixtures in hooks.test.mjs flagged only by full-history gitleaks (leave).
7. Older open: M0 gaps (docker compose up health S0.8, e2e/axe S0.10); MG-020 LOW items; MG-043 minors; backend LOW lint gaps (MG-029); seo-engineer en segments; PG_SHARED_DB_FILES guard; MG-022 final security confirmation; local "run the site with npm" runbook not verified end-to-end.
8. Business/legal: all Q-01..Q-33 on interim defaults (owner decision); re-ask Go-live rows before production (M11).
