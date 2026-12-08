# MAĞARA — Session Handoff

> **Every new session reads this file first.** It is the single source of truth for project state. The Team Lead updates it after every milestone, at safe checkpoints, and before ending a session.
> Last updated: 2026-12-08 · by Team Lead · checkpoint: Phase 1–2 done (MG-012), design done (MG-013); DB schema, threat model, stack skills, mockups in progress

## 1. Objective and scope
Production-ready Azerbaijani-language (AZN) e-commerce site for men's gifts and gift boxes: storefront, catalog, guided gift discovery, custom gift box builder, search, cart, checkout with sandbox online payment, delivery, customer accounts, orders and tracking, promotions, legal pages, and a full RBAC admin panel with audit log and real analytics.
Full owner brief (verbatim): [docs/product/owner-brief.md](docs/product/owner-brief.md).
**Out of scope until the owner explicitly authorizes it:** AI search, RAG, embeddings, vector search, LLM features. No paid services or deployment without owner approval.

## 2. Current phase
Phase 1 (Requirements) and Phase 2 (Architecture) done; Phase 3 design package done, owner-review mockups in progress. Phase 2 follow-ups in progress: physical DB schema (MG-015), threat model (MG-016), stack skills (MG-017). Next: Phase 4 foundation (M0).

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
- MG-013: design package in `docs/design/` (start at `docs/design/README.md`): "cave + ember" identity, tokens (`tokens.css` is the implementation source), IA, journeys, components, 19 page specs. Fonts Archivo + Source Serif 4 via `@fontsource-variable`. Open: ə/₼ glyph check, outlined logo SVG, native Azerbaijani copy review.

## 7. Work in progress
| Task | Owner | Status | What |
|---|---|---|---|
| MG-006 | team-lead | in_review | confirm skills-engineer now runs on Sonnet at its next dispatch |
| MG-014 | ui-ux-designer | in_progress | static HTML mockups for owner review (`docs/design/mockups/`) |
| MG-015 | database-administrator | in_progress | physical schema, indexes, migrations, backup plan (`docs/architecture/database/`) |
| MG-016 | security-engineer | in_progress | threat model, SEC requirements, verification checklist (`docs/security/`) |
| MG-017 | skills-engineer | in_progress | P0/P1 stack skills; LES-006 pointer (closes MG-006 if run on Sonnet) |

## 8. Pending tasks (planned order)
1. Foundation: repo scaffold, Docker, CI, migrations, test tooling.
4. Implementation milestones (catalog → cart/checkout/payment → accounts/orders → admin → promotions/content/analytics).
5. QA, security, accessibility, performance, browser review; production readiness.

## 9. Known bugs and blockers
- **Sandbox environment limits (owner decision pending):** `allowLocalBinding: false` blocks dev servers, local DB ports, and Playwright browser review; network allowlist blocks browser/engine downloads; Docker beyond `ps/logs` is not usable from sandboxed Bash. Needed before Phase 4 verification.

## 10. Important decisions
- ADR-001..014 accepted (see §3). Stack choice delegated to the Architect by the owner brief §4.
- Design identity "cave + ember" (MG-013).

## 11. Outstanding business requirements (owner input needed; site keeps these admin-configurable meanwhile)
Full list with interim defaults: [docs/product/open-questions.md](docs/product/open-questions.md) (Q-01..Q-30). Go-live blockers: Q-01 legal entity/contacts, Q-02 catalog content, Q-03 payment provider, Q-04 delivery, Q-05 returns, Q-06 VAT, Q-09 discovery steps, Q-12 fiscal receipts, Q-13 legal texts, Q-14 personal-data law, Q-16 hosting, Q-18 email sender, Q-19 domain. Summary: legal entity and contact details; category tree and gift-discovery filter order; payment provider; delivery methods, zones, prices; VAT; returns policy; guest checkout; stock reservation timing; discount types; admin roles; hosting budget/provider; SEO/performance targets.

## 12. Database and migration status
No database yet.

## 13. Testing status
Hook regression suite (`node .claude/hooks/test/hooks.test.mjs`) passing as of MG-009. No application tests yet.

## 14. Skill updates
LES-001..006 recorded (MG-007). Pending: LES-006 pointer in `knowledge-devops`.

## 15. Recent changes and commits
- `d38f685` Set up the MAĞARA multi-agent engineering team.

## 16. Startup and test commands
- Team status: `node .claude/team/bin/team-status.mjs`
- Hook tests: `node .claude/hooks/test/hooks.test.mjs`
- Application: not scaffolded yet.

## 17. Exact next steps
1. Collect MG-014..MG-017 reports; publish mockups to the owner (private artifact).
2. Get owner decision on `sandbox.network.allowLocalBinding: true` (deployment-strategy.md §8 #1).
3. Plan M0 foundation tasks: devops (Docker/compose/CI), backend (Next scaffold, config, http helpers, health), DBA (migrations/seed), frontend (tokens, fonts, layout shell); verify with code-reviewer + qa-engineer.
