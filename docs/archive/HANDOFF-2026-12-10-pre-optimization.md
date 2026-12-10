# MAĞARA — Session Handoff

> **Every new session reads this file first.** It is the single source of truth for project state. The Team Lead updates it after every milestone, at safe checkpoints, and before ending a session.
> **Last updated: session #7 (2026-12-10 ~11:15) · by Team Lead.** Session #7 done: MG-070 consent_record writes at registration + operator reset purpose (f9538d4); MG-071 migration 0005 consent source 'registration' + MG-072 PRIVACY_NOTICE_VERSION (1a234b0); MG-074 hooks: subagent asks → deny, hook_deny log (77a6d4b); MG-073 M1 D1 customer auth pages az+en (security PASS after MEDIUM/LOW fixes, QA E2E 78/78, axe 0); MG-075 bugfix migration 0006 seeds locale 'en' (QA verified; done after lesson). In progress: MG-076 skills-engineer curating LES-021.. (MG-073/075 lessons). Local run without Docker verified (§16). CI green on 1a234b0. **Owner policy 2026-12-10 (tiered verification):** security-engineer only for auth/sessions/crypto, secrets, permissions/settings/hooks, new deps/third-party tools, DB grants, LLM surface; no re-verify after LOW/INFO fixes with an exact fix (Team Lead checks the diff); lesson/doc/text-only → Team Lead; other code/tests → code-reviewer or qa-engineer.

## 1. Objective and scope
Production-ready Azerbaijani-language (AZN) e-commerce site for men's gifts and gift boxes: storefront, catalog, guided gift discovery, custom gift box builder, search, cart, checkout with sandbox online payment, delivery, customer accounts, orders and tracking, promotions, legal pages, and a full RBAC admin panel with audit log and real analytics.
Full owner brief (verbatim): [docs/product/owner-brief.md](docs/product/owner-brief.md).
**Out of scope until the owner explicitly authorizes it:** AI search, RAG, embeddings, vector search, LLM features. No paid services or deployment without owner approval.

## 2. Current phase
Milestone **M1 (Identity and admin shell)** in progress. M0 foundation done (open small gaps in §17). M1: A DB migration 0003 ✅ (MG-049) · B1 staff auth ✅ (MG-053/055) · B2 staff management API ✅ (MG-057) · C customer auth ✅ (MG-061, MG-070..072) · D1 customer auth pages ✅ (MG-073, MG-075) · D2 admin shell + staff auth pages ⏳ (last big M1 item). Owner decision 2026-12-09: build with interim business defaults (§11).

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
| MG-061 | backend-engineer | done (security-engineer; LES-019/020) — pushed e59d6aa | M1 C customer auth: 9 `/api/v1/auth/*` routes, shared auth primitives, `auth: 'customer'`, `__Host-mg_session` (Lax, idle 30 d/abs 90 d), per-realm argon2 slots + failure-spike audit (SEC-26), neutral mail greeting for unverified addresses; mail paths `/hesab/tesdiq#t=`, `/hesab/sifre-berpasi#t=`, `/hesab/daxil-ol` |
| MG-063, MG-065 | database-administrator | done (security-engineer) — pushed e59d6aa | migration 0004: append-only consent_record (owner+flag purge guard, server-set id/recorded_at trigger), customers.terms_version, auth_tokens purpose `operator_password_reset` (staff-only), REVOKE EXECUTE FROM PUBLIC on all trigger fns |
| MG-066, MG-069 | skills-engineer | done (security-engineer) — pushed 36f9f20, 98b6fc9 | graphify (graphifyy 0.9.129) repo-scoped: `tools/graphify/graphify.sh` guarded wrapper, skill `graphify`, MCP stdio via `.mcp.json`, post-commit code-only refresh; preloaded for architect/backend/code-reviewer/security/qa/DBA |
| MG-067 | skills-engineer | done (code-reviewer) — pushed 36f9f20 | ponytail v5.3.3 skills (ponytail, -review, -audit, -debt) byte-identical + `maghara-ponytail-precedence` (team rules > ponytail) |
| MG-068 | skills-engineer | done | LES-019, LES-020 |
| MG-070 | backend-engineer | done (security-engineer) — f9538d4 | consent_record (marketing_email) + customers.terms_version in registration tx; operator reset tokens purpose `operator_password_reset` (legacy `OP-` password_reset accepted until expiry) |
| MG-071, MG-072 | DBA, backend-engineer | done (security-engineer) — 1a234b0 | migration 0005 consent source 'registration'; PRIVACY_NOTICE_VERSION separate from TERMS_VERSION |
| MG-073 | frontend-engineer | done (security-engineer, QA E2E 78/78, axe 0) | `/hesab/daxil-ol`, `/hesab/qeydiyyat`, `/hesab/tesdiq`, `/hesab/sifre-berpasi`, `/hesab` (+ /en); `src/components/forms/**` (method=post, submit disabled until hydrated), fragment token cleared on use/unmount; native inputs (RAC not installed) |
| MG-074 | team-lead | done (security-engineer) — 77a6d4b | hooks: subagent long-command/askWhy → deny with no-retry guidance; subagent denies logged `hook_deny`; hooks.test 533/0 |
| MG-075 | database-administrator | done (qa-engineer; LES-023) | bugfix: migration 0006 seeds locale `en` (FK customers.preferred_locale); tests every LOCALES value seeded + register en |
| MG-076 | skills-engineer | done | LES-021..024 |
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
- Session #7: `npm test` 798 passed/37 skipped/3 todo; `test:pg` 835 passed; lint, typecheck, format, i18n:check, build green; hooks.test 533/0. QA E2E (Playwright + axe, system Chrome, scratch script, not in repo) 78/78 az+en. Playwright is not a repo dependency yet → `e2e/` empty.
- Session #6 (e59d6aa): `npm test` 760 passed/37 skipped/3 todo; `test:pg` 797 passed/3 todo; lint, typecheck, prettier green; hooks.test 518/0. CI green on b1a8d74.
- Session #5 (969149d): `npm test` 670 passed/28 skipped/4 todo; `test:pg` 698 passed/4 todo; lint, typecheck, build, format:check green. Hook suite 475/475 (with uncommitted MG-060). CI on e4e1ff2: all green except gitleaks (fixed by MG-058); CI on 969149d pending at checkpoint.
- One unreproduced intermittent `npm test` failure (repo-structure boundary test) seen once in MG-053 → QA rerun follow-up.
- Vitest projects: `unit` + `pg-shared-db` (serial; keep `PG_SHARED_DB_FILES` in sync, LES-010). E2E (Playwright + axe) runs in CI; local e2e setup still thin.

## 14. Skill updates
LES-001..024 recorded. Session #7: LES-021 (credential forms method=post + submit disabled until hydrated), LES-022 (fragment-secret cache cleared on last unmount), LES-023 (FK-backed contract enum seeded by migration + test), LES-024 (prettier on drizzle meta after generate). Next LES-025. Session #6: LES-018 (allow rules for destructive commands check the raw shell word), LES-019 (per-realm argon2 slots, failure-spike counter in every login realm, count-based timing tests), LES-020 (no user-supplied profile fields in mail to unverified addresses). Next LES-021. No unprocessed drafts. Curate via skills-engineer, then mark drafts processed in `.claude/team/state/lesson-drafts.json`.

## 15. Recent changes and commits
- `969149d` (session #5, pushed under owner standing authorization): M1 B2 staff management API (MG-057), gitleaks fix (MG-058), LES-016/017, owner interim-defaults decision.
- `e4e1ff2` (session #5, pushed with owner approval): M1 B1 staff auth + CLIs (MG-053), SEC-23 common-password list etc. (MG-055), Trivy image fixes (MG-054), LES-015.
- `a72ba26` (session #4): migration 0003 identity/RBAC/audit (MG-049), CI fixes (MG-050).
- Not committed on purpose: `hdr.json` (debug artifact), `Learning.code-workspace` (owner's), `next-env.d.ts` (flips between dev/build).

## 16. Startup and test commands
- Install: `npm ci` · Lint: `npm run lint` · Types: `npm run typecheck` · Tests: `npm test` · Real PG: `npm run test:pg` · Build: `npm run build`
- Docker works directly (Docker Desktop). Runbook: `docs/runbooks/local-docker.md`
- **Local run without Docker (verified session #7, PGlite):** `.env` from `.env.example` minus the 9 secret keys + `scripts/ops/gen-secrets.sh >> .env`; then `node --env-file=.env --import tsx scripts/db/migrate.ts`, same for `scripts/db/seed.ts`, then `npm run dev` → `http://localhost:3000`, `/en`, admin on `http://admin.localhost:3000/admin` (404 on the storefront host by design). Note: `npm run db:*` scripts do NOT load `.env` themselves.
- Team status: `node .claude/team/bin/team-status.mjs` · Hook tests: `node .claude/hooks/test/hooks.test.mjs`
- Keep-awake: `caffeinate -ims` (display may sleep, system must not) — restart it in a new session while the team works.

## 17a. Exact next steps (session #7, 2026-12-10 ~11:15) — read this first
1. Confirm CI green on the session #7 final push (`gh run list --branch main --workflow CI --limit 3`).
2. **M1 D2 (next, last big M1 item):** frontend admin UI per `docs/design/pages/admin-shell.md` + `admin-patterns.md` + `admin-content-users-audit.md`: admin shell (permission-filtered nav, 403, noindex, session-expiry redirect to login preserving target), staff login + TOTP step + first-login enrolment, invite accept `/admin/davet`, reset `/admin/sifre-berpasi`, staff/roles/audit screens on the existing MG-057 API. Reuse `src/components/forms/**` (LES-021). Admin host is `admin.localhost:3000` in dev. Verifiers: security-engineer, then qa-engineer E2E (scratch PGlite setup as in MG-073 log; `npm run staff:bootstrap` for the first Owner), then ONE combined ui-ux-designer visual pass over customer auth pages (deferred from MG-073) + admin.
3. Small M1 follow-ups (backend/frontend): mail links honour the user's locale (`src/server/customer/mail.ts` always az); resend-verification for unverified signed-in users; neutral state on refresh after a used verify link; remove legacy `password_reset`+`OP-` branch in `isOperatorResetRow` one release after first deploy.
4. Consider adding Playwright as a dev dependency + `e2e/` specs (security review for the new dep) so QA E2E runs in CI instead of a scratch script.
5. Team Lead habits (owner request 2026-12-10, avoid prompts): plain `git push origin main` only; `.claude/team/**` via Edit/Write only; create a task file in a separate call BEFORE dispatching; front-matter lists inline (`["a", "b"]`).

## 17. Older next steps (session #6 end, 2026-12-10 ~09:50)
1. New session: restart `caffeinate -ims`; read this file; `node .claude/team/bin/team-status.mjs`; `git status`; `gh run list --branch main --workflow CI --limit 3` — confirm CI green on the last push (session #6 final commit); fix anything red.
2. Graphify on this machine: venv + graph exist (gitignored). Fresh clone: `tools/graphify/setup.sh && tools/graphify/graphify.sh build`; `.git/hooks/post-commit` is NOT versioned → reinstall with `cp tools/graphify/post-commit .git/hooks/post-commit && chmod +x .git/hooks/post-commit`. Semantic (docs) pass costs Claude quota (~11k tokens/file) — run only on demand on small subsets; full-repo semantic pass not done. SQL is not parsed (needs tree-sitter-sql + new vetting if wanted). Agents use the `graphify` skill / `mcp__graphify` tools for structure questions; ponytail skills preloaded per matrix.
3. **Next feature work (backend, via prompt-engineer if new owner request; otherwise continue):** consent-write task — insert `consent_record` rows (terms / marketing_email) in the registration tx with notice_version, read id/recorded_at via RETURNING (trigger overrides client values), set `customers.terms_version`; switch operator reset tokens to purpose `operator_password_reset` (accept legacy `OP-` until expiry, then drop); customer reset keeps purpose `password_reset` + customer_id. Verifier: security-engineer (auth/user data).
4. Then **M1 D**: frontend admin shell (S1.5) + staff login/TOTP/invite `/admin/davet`/reset `/admin/sifre-berpasi` + customer login `/hesab/daxil-ol`, register, verify `/hesab/tesdiq`, reset `/hesab/sifre-berpasi`; map zod `custom` + named error codes; verifiers qa-engineer + security-engineer; ui-ux-designer visual check.
5. Push policy (owner, 2026-12-09): Team Lead pushes verified, gate-green work without asking (non-force), watches CI, reports after. Before pushing, scan with `tools/graphify/bin/gitleaks git --config .gitleaks.toml --log-opts=origin/main..HEAD` (generic-api-key false positives on words like "Trivy/gitleaks" broke CI once).
6. Follow-ups:
   - Team Lead hook task: edits to `tools/graphify/**` and `.mcp.json` must require security review (they auto-run via allow rules/post-commit) — MG-066 LOW-4; also `env -C <dir>` not recognised by findCmd (MG-060 LOW). Run `node .claude/hooks/test/hooks.test.mjs` after.
   - DBA (next migration / analytics prep): pg-only.test.ts non-owner DELETE test — commit GRANT inside try; `ALTER DEFAULT PRIVILEGES FOR ROLE mg_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC` (+ per schema analytics/ops) + test over prosecdef fns.
   - Optional: test that a verified customer is greeted by name; agent-skill-matrix secure-session-auth drift; flaky `tests/integration/http/lint-bans.test.ts` under load (seen once) + older intermittent repo-structure test → QA rerun.
   - Older: distinct staff reset purpose switch (item 3); architect: Owner-email lockout DoS (LOW design); common-passwords JSON eager-loaded via barrel (INFO); esbuild override pin (MG-050); app+backup share uid 10001; 2 synthetic curl-auth fixtures in hooks.test.mjs flagged only by full-history gitleaks (leave).
7. Older open: M0 gaps (docker compose up health S0.8, e2e/axe S0.10); MG-020 LOW items (/en prefetch loop); MG-043 minors; backend LOW lint gaps (MG-029); seo-engineer en segments; PG_SHARED_DB_FILES guard; MG-022 final security confirmation. (Local npm run verified 2026-12-10, see §16.)
8. **Owner 2026-12-10: "work without me" (MG-074).** Remaining owner prompts were: subagent long commands / askWhy (now deny for subagents), Team Lead habits. Team Lead MUST: run `git push origin main` exactly (no pipe/`&&`/`2>&1`), edit `.claude/team/**` only with Edit/Write (never Bash), avoid writing auto-memory files (each write prompts the owner; exemption was refused by the auto-mode classifier) — keep notes in HANDOFF instead.
8a. **Owner decision 2026-12-10:** storefront nav tabs 404 because their pages are not built yet — owner understood; NO "coming soon" placeholders, NO reprioritization; continue milestones in plan order.
8b. **Session #7 (2026-12-10):** CI green on 0988329. MG-070 done (security PASS) pushed f9538d4. MG-071 (migration 0005: consent source 'registration') + MG-072 (backend uses it, PRIVACY_NOTICE_VERSION split) in security review. Follow-up: remove legacy `password_reset`+`OP-` branch in `src/server/staff/tokens.ts` `isOperatorResetRow` one release after first deploy. Task front matter lists must be inline (`["a", "b"]`) — block YAML lists parse empty → agent bound read-only.
8. Business/legal: all Q-01..Q-33 on interim defaults (owner decision); re-ask Go-live rows before production (M11).
