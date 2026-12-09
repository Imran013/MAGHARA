# MAĞARA Decisions Log (ADR-style)

Accepted, proposed, and superseded project decisions. Newest entries at the bottom. IDs are sequential and never reused.

**Next ID: ADR-023**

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

### ADR-015 — Physical schema decisions resolved at MG-015 review
- Status: Accepted · Date: 2026-12-08 · Task: MG-015 · Deciders: database-administrator (proposal), Team Lead
- Decision: (1) UUIDv7 PKs; money as `bigint` qəpik via `money_minor` domain; (2) category slugs unique per locale across the whole tree (API addresses `/categories/{slug}`), superseding the per-sibling wording in domain-model §1; (3) promotion usage limits are held at order placement (pending redemptions count) and consumed at payment; (4) payment transitions add `initiated→paid|failed|cancelled` and `failed_verification→paid|failed` (early webhooks, manual review exit); (5) DB roles are `mg_owner` (migrations/DDL), `mg_app` (runtime, no UPDATE/DELETE on append-only tables), `mg_readonly` — ADR-012 naming aligns to these; (6) custom SQL (triggers, deferrable FKs, grants) lives in reviewed migrations; `drizzle-kit push` is forbidden.
- Consequences: DDL smoke test on PGlite + PG 18 is part of the first migration PR; media backup frequency stays an owner decision (Q-16).

### ADR-016 — Admin on a separate origin
- Status: Accepted · Date: 2026-12-08 · Task: MG-025 · Verified: security-engineer
- Decision: admin UI/API served only on `ADMIN_ORIGIN` (second Caddy site, `ADMIN_SITE_ADDRESS`); host gate + CSRF expected Origin chosen per route group; separate `__Host-` cookies per origin (`mg_session`, `mg_staff`).

### ADR-017 — Late/duplicate payment and order review
- Status: Accepted · Date: 2026-12-08 · Task: MG-025 · Verified: security-engineer
- Decision: a payment confirmed after cancellation/expiry, or a duplicate capture, moves the order to review (`review_required_at/review_reason/review_resolved_at`) instead of auto-refunding or auto-confirming; reinstatement allows `cancelled→confirmed`.

### ADR-018 — Staff lifecycle and step-up
- Status: Accepted · Date: 2026-12-08 · Task: MG-025 · Verified: security-engineer
- Decision: staff bootstrap/recover via CLI only, no seeded staff credentials; invite + reset flows; Owner requires TOTP (app rule, EX-03); step-up re-auth (10 min window) for money movement, privilege changes, PII export, settings writes.

### ADR-019 — Session, token and config hardening
- Status: Accepted · Date: 2026-12-08 · Task: MG-025 · Verified: security-engineer
- Decision: order access token in `__Host-mg_oa` cookie; customer sessions idle 30 d / absolute 90 d, staff idle 30 min / absolute 12 h; `PAYMENTS_ALLOW_SANDBOX` removed — sandbox only when `APP_ENV` ∈ development/test/staging (EX-01); email-link tokens in URL fragment, consumed by POST; `LOG_HMAC_KEY` added, `SESSION_SECRET` dropped, `TOTP_ENC_KEY` 64 hex with key id; RateLimiter: security limits in PostgreSQL (fail closed), public reads in memory (EX-05); lockout keyed by email hash (EX-02); gift message max 200.

### ADR-020 — Operations: migrate image, media keys, pg-boss schema
- Status: Accepted · Date: 2026-12-08 · Task: MG-025 · Verified: security-engineer
- Decision: separate `migrate` image accepted; media keys `<2hex>/<assetId>-<width>.<avif|webp|jpg>`; `pgboss` schema owned by `mg_owner`.
- Clarification 2026-12-09 (MG-042, verified security-engineer): variant widths are a closed set {320,640,960,1440,2048}; the JPEG fallback is the largest allowed width ≤ min(1440, source), exactly one JPEG per asset; uploads narrower than 320 px → 422. DB CHECKs: width allowlist, key width = `width` column, JPEG ≤ 1440, partial unique JPEG per asset.

### ADR-021 — DB log store and consented customer events
- Status: Accepted · Date: 2026-12-09 · Task: MG-027 · Verified: security-engineer (F1–F11), architect consistency check
- Decision: `ops.app_log` alongside stdout (pino multistream sink, never blocks a request, allow-listed redacted fields, `mg_app` insert-only; 30 d info / 180 d warn+ and security). Consent-gated `analytics.event` (pseudonymous `__Host-mg_vid` / `analytics_subject`, server-side consent check against append-only `consent_record`, 13 months, erasure functions) read by role `mg_analytics`; consent proof 3 years. Data only for the owner's own models, no third-party sharing or sale; legal review owner-arranged. Amends ADR-008, ADR-012, ADR-019 AR-11; replaces EX-09 as worded; widens EX-05; EX-08 accepted-temporary (customer 2FA post-launch, backlog P.1).
- Clarification 2026-12-09 (MG-042, verified security-engineer): `consent_record` purge — `consent_record_guard()` (SECURITY INVOKER) + `forbid_truncate()`; DELETE only by the table owner inside definer `analytics.purge_expired()` (pinned search_path, no params, hard-coded rule) which sets tx-local `mg.purge_ctx='consent_retention'`; the flag is not a security boundary, grants are. Expiry = earliest of next row for the subject (ordered by `recorded_at, id`), 12-month analytics expiry, `anonymised_at`; deleted 3 years later, events first, batches of 10k; `customer_id` FK → RESTRICT.

### ADR-022 — English locale, open taxonomy with brand/price facets, single gifts vs boxes, age-restricted categories
- Status: Accepted · Date: 2026-12-09 · Task: MG-032 · Verified: security-engineer (1 Medium + 6 Low + 1 Info fixed, re-checked)
- Decision: English at launch via next-intl ≥ 4.9.1 `as-needed` (az unprefixed, `/en`), no locale detection, `alternateLinks: false`, absolute URLs from `APP_ORIGIN`; translation side tables (az required, en optional, per-field fallback → noindex + canonical to az); visibility checked before slug redirects (relative `Location`, 404 for hidden). Brand entity; brand/price/attr facets on `GET /products` (builder uses it with `boxEligible`), strict query limits (422), scoped signed cursor bound to filters, base visibility predicate never dropped from counts, 120/min faceted first page. `sold_separately`. Age-restricted categories: hidden and unsellable unless every restricted source AND the global kill switch are on (default off, fail closed); checkout attestation (422), payment retry re-check, delivery ID check; enabling or removing a restriction needs `catalog.publish` + step-up + audit, per-category stop is fast. Amends ADR-007, ADR-010, ADR-013, ADR-014, ADR-015(2). Legal: Q-31 (licence/age verification) open — sales stay off until resolved.

### Owner decision 2026-12-09 — interim business defaults (Q-01..Q-33) are the working baseline
- Status: Accepted (owner) · Date: 2026-12-09 · Task: — (recorded by Team Lead)
- Decision: the owner has no business answers yet; build everything with the interim defaults in `docs/product/open-questions.md` as written. Keep them admin-configurable/reversible and `[DEMO]`-marked; do not stop work to ask these questions again.
- Consequences: Go-live rows (Q-01..06, 09, 12..14, 16, 18, 19, 31) must be re-asked before production; the M11 go-live checklist blocks real orders until answered. Q-20 effectively answered (GitHub + Actions).
- Revisit when: preparing production (M11) or when the owner supplies any answer.

Convention: ADR files are named `docs/architecture/adr/ADR-NNN-<slug>.md` (Team Lead decision, MG-012).
