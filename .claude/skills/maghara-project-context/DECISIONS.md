# MAĞARA Decisions Log (ADR-style)

Accepted, proposed, and superseded project decisions. Newest entries at the bottom. IDs are sequential and never reused.

**Next ID: ADR-015**

## Entry format

```
### ADR-NNN — <decision title>
- Status: Proposed | Accepted | Rejected | Superseded by ADR-NNN
- Date: YYYY-MM-DD
- Task: MG-NNN
- Deciders: <roles; owner approval noted by Team Lead>
- Context: <problem, forces, constraints>
- Options considered: <option — pros/cons, one line each>
- Decision: <what was decided, precise and testable>
- Consequences: <positive, negative, follow-up tasks; skills to add/remove>
- Revisit when: <condition that would reopen it>
```

## Decisions

Current phase (2026-12-08): Phase 2 architecture accepted; Phase 3 design done (MG-013); next: DB schema (DBA), threat model (Security), stack skills, then M0 foundation. Full ADR texts (context, options, consequences, revisit triggers) live in `docs/architecture/adr/ADR-NNN-*.md`; the entries below are the binding summaries.

### ADR-001 — Modular monolith
- Status: Accepted · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect; accepted by Team Lead (owner brief §4 delegates stack choice to the Architect)
- Decision: one Next.js app serves storefront, `/admin` and `/api/v1`; framework-agnostic domain modules in `src/server/<module>`; one PostgreSQL database; no Redis, broker or microservices.

### ADR-002 — Runtime and toolchain
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: Node 26 LTS, TypeScript 6.0.3 strict (TS 7 blocked by typescript-eslint peer range), Next.js 16.5.1 App Router (`proxy.ts`, standalone output), React 19.3.1, npm with exact pins, ESLint 9.39.5 (ESLint 10 blocked by eslint-plugin-react), Prettier 3.10.2.

### ADR-003 — Database and data access
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: PostgreSQL 18 (prod + CI authoritative); Drizzle ORM 0.45.4 + drizzle-kit 0.31.11 with reviewed SQL migrations; PGlite 0.6.2 for in-process tests.

### ADR-004 — API style
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: REST JSON `/api/v1`, no Server Actions; Zod 4.6.7 schemas are the contract, OpenAPI generated via zod-openapi 6.0.3; camelCase, RFC 9457 errors, cursor pagination, Idempotency-Key, ETag/If-Match.

### ADR-005 — Authentication and authorization
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: own DB-backed sessions; separate customer and staff realms/cookies; argon2id (@node-rs/argon2); mandatory staff TOTP (@oslojs/otp); permission-based RBAC; append-only audit log.

### ADR-006 — Payments
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: `PaymentProvider` interface (hosted payment page, signed webhook, status query, refund). Sandbox adapter clearly labelled, payments flagged `is_test`; production refuses the sandbox adapter; never fabricate success. Real provider pending owner (Q-03).

### ADR-007 — Search and the RAG seam
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: PostgreSQL FTS + pg_trgm over app-normalized text (`normalizeAz`; `unaccent` does not fold ə) behind a `CatalogSearch` interface; `buildSearchDocument` + `catalog.item.changed` jobs are the seam for a future HybridCatalogSearch. No embeddings/LLM until owner authorizes.

### ADR-008 — Background jobs
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: pg-boss 12.41.0 inside the app process (`instrumentation.ts`); transactional enqueue verified in M0 spike, outbox table as fallback.

### ADR-009 — Media
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: local volume behind a `MediaStorage` interface; sharp 0.35.6 generates AVIF/WebP variants; Caddy serves `/media`.

### ADR-010 — Frontend
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: CSS Modules + designer tokens (`docs/design/tokens.css`), React Aria Components 1.23.0, TanStack Table 9.3.1 (admin), next-intl 4.16.4 (az only, i18n-ready), self-hosted fonts via `@fontsource-variable` (latin + latin-ext subsets required; prices in Archivo — Source Serif 4 lacks ₼), markdown-it with `html:false`. No Google Fonts CDN.

### ADR-011 — Testing
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: Vitest 5.1.2 (+ PGlite, fast-check), Playwright 1.65.2 (system Chrome locally, all engines in CI), axe 4.14.1, Lighthouse CI 0.16.1.

### ADR-012 — Delivery pipeline and hosting
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: Docker Compose on one VPS (Caddy, app, postgres:18, backup), GitHub Actions + GHCR, manual deploy approval, pg_dump hourly/daily/weekly kept off-host, pino logs. Nothing bought or deployed without owner approval (Q-16).

### ADR-013 — Money, time, locale
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: AZN as integer qəpik, half-up rounding, largest-remainder allocation; Asia/Baku; locale-keyed content; `normalizeAz` / `slugifyAz` in app code.

### ADR-014 — Transactional email
- Status: Accepted · Date: 2026-12-08 · Task: MG-012
- Decision: `Mailer` interface; file adapter in dev/test, SMTP (nodemailer 10.6.4) in production (sender pending Q-18).

Convention: ADR files are named `docs/architecture/adr/ADR-NNN-<slug>.md` (Team Lead decision, MG-012).
