# MAĞARA — Architecture Overview

- Status: ADR-001…ADR-015 accepted (`DECISIONS.md`). Updated 2026-12-08 by MG-025 for the security architecture decisions ADR-016…ADR-020 (proposed until the Team Lead records them). Updated 2026-12-09 by MG-032 for ADR-022 (proposed).
- Related: [ADRs](adr/), [api-contracts.md](api-contracts.md), [domain-model.md](domain-model.md), [repo-structure.md](repo-structure.md), [testing-strategy.md](testing-strategy.md), [deployment-strategy.md](deployment-strategy.md), [skill-gaps.md](skill-gaps.md), requirements in [../product/requirements.md](../product/requirements.md).

## 1. Shape in one paragraph
A **modular monolith**: one TypeScript codebase and one deployable Next.js 16 application that serves the storefront (SSR), the admin panel (`/admin`), and a versioned REST API (`/api/v1`). The storefront is served on `APP_ORIGIN`. The admin pages and `/api/v1/admin/**` are served by the same app only on a separate host, `ADMIN_ORIGIN` (ADR-016). Business logic lives in framework-agnostic server modules under `src/server/**`; pages and route handlers are thin adapters over them. One PostgreSQL 18 database holds all state, including the background job queue (pg-boss). Uploaded media is stored on a mounted volume behind a storage interface. Caddy terminates TLS in front. No Redis, no message broker, no microservices, no paid services (ADR-001).

## 2. Stack (exact versions pinned at scaffold; verified on npm 2026-12-08)

| Concern | Choice | ADR |
|---|---|---|
| Runtime | Node.js 26 (Active LTS), npm 11 with committed `package-lock.json`, `save-exact` | ADR-002 |
| Language | TypeScript 6.0.3, `strict`, ESM (TS 7.x not yet supported by `typescript-eslint`/`eslint-config-next`, peer range `<6.1`) | ADR-002 |
| Web framework | Next.js 16.5.1 (App Router, Server Components, `proxy.ts`, standalone output), React 19.3.1 | ADR-002 |
| API | REST JSON `/api/v1` route handlers; Zod 4.6.7 schemas as contract source; OpenAPI 3.1 generated with zod-openapi 6.0.3 | ADR-004 |
| Database | PostgreSQL 18 (prod, CI); PGlite 0.6.2 in-process for fast local tests (PostgreSQL 19 core) | ADR-003 |
| ORM / migrations | Drizzle ORM 0.45.4 (`node-postgres` driver `pg` 8.23.1; `pglite` driver in tests), drizzle-kit 0.31.11 SQL migrations | ADR-003 |
| Auth | Own session module: DB sessions, argon2id (`@node-rs/argon2` 2.2.2), TOTP (`@oslojs/otp` 1.1.0), `@oslojs/crypto`/`@oslojs/encoding` | ADR-005 |
| Payments | `PaymentProvider` interface + sandbox adapter | ADR-006 |
| Search | PostgreSQL full-text (`simple` config) + `pg_trgm` over app-normalised text per locale (`normalizeAz` for `az`, `normalizeEn` for `en`), behind `CatalogSearch` | ADR-007, ADR-022 |
| Jobs | pg-boss 12.41.0 inside the app process (`instrumentation.ts`) | ADR-008 |
| Media | `MediaStorage` interface, local-volume adapter; sharp 0.35.6 variants (AVIF/WebP) | ADR-009 |
| UI | CSS Modules + design tokens (`docs/design/tokens.css`), React Aria Components 1.23.0, next-intl 4.16.4 (`az` default unprefixed + `en` under `/en`, ADR-022), TanStack Table 9.3.1 (admin), self-hosted fonts | ADR-010 |
| Content | Markdown via markdown-it 15.0.3 with `html: false` | ADR-010 |
| Tests | Vitest 5.1.2, PGlite, Playwright 1.65.2 (system Chrome locally; all engines in CI), @axe-core/playwright 4.14.1, Lighthouse CI 0.16.1 | ADR-011 |
| Quality | ESLint 9.39.5 + eslint-config-next 16.5.1, Prettier 3.10.2, tsx 4.23.15 for scripts | ADR-002 |
| Email | `Mailer` interface: file adapter (dev/test), SMTP via nodemailer 10.6.4 (prod) | ADR-014 |
| Logging | pino 10.4.0 JSON to stdout + buffered DB sink (`ops.app_log`); consented customer events in `analytics` | ADR-012, ADR-021 |
| Delivery | Docker (node:26-bookworm-slim, digest-pinned), Docker Compose (app, postgres:18, caddy:2, backup), GitHub Actions | ADR-012 |
| Money / locale | Integer qəpik, AZN only; locales `az` (default) and `en` with per-field `az` fallback; `Asia/Baku` | ADR-013, ADR-022 |

Version rule: patch updates freely via lockfile PRs; minor/major updates of the rows above need a short note in the PR; a framework major (Next, React, Drizzle 1.0, TS 7) needs an ADR amendment.

## 3. Components

```mermaid
flowchart LR
  B[Browser] -->|HTTPS storefront host| C[Caddy 2<br/>TLS, /media static<br/>2 site blocks]
  S[Staff browser] -->|HTTPS admin host| C
  P[Payment provider] -->|signed webhook| C
  C --> A
  subgraph A[app container — Next.js 16 standalone]
    PX[proxy.ts<br/>nonce CSP, request id, host gate]
    RSC[Server Components<br/>storefront + /admin pages]
    API[/api/v1 route handlers/]
    SVC[src/server modules<br/>catalog · search · discovery · boxes · cart · pricing · promotions · checkout · orders · payments · delivery · customers · identity · staff · content · analytics · audit · media]
    J[pg-boss workers]
    PX --> RSC & API
    RSC --> SVC
    API --> SVC
    J --> SVC
  end
  SVC --> DB[(PostgreSQL 18<br/>data + pgboss schema)]
  SVC --> M[(media volume)]
  C -.serves read-only.-> M
  SVC --> SMTP[SMTP server]
  SVC --> PP[Payment provider API]
```

- **Pages read** by calling server modules directly from Server Components (no HTTP hop).
- **All mutations** (storefront and admin) go through `/api/v1` route handlers. No Server Actions: one mutation surface means one place for validation, authorization, CSRF checks, idempotency, rate limits, audit, and contract tests.
- **`proxy.ts`** adds headers (nonce CSP) and the request id. It also applies the **host gate** (ADR-016): admin paths only on the admin host, storefront paths only on the storefront host, unknown hosts 404. It may redirect `/admin` to sign-in when no staff cookie is present. It is never the authorization layer; every handler and every admin page loader calls `requirePermission()` itself.

## 4. Server module rules
- Each module in `src/server/<module>/` exposes `index.ts` (public functions and types). Other modules import only that file; lint rule enforces it (`repo-structure.md` §3).
- Modules receive a `Ctx` (`{ db, actor, requestId, now, logger }`) so they run identically in route handlers, Server Components, jobs, and tests.
- Every write that changes business state runs in one DB transaction that also writes its audit record (admin) and enqueues its jobs.
- Only `pricing` computes money; `checkout` and `cart` call it. Only `orders/state-machine.ts` changes order/payment/delivery status.

## 5. Key flows

**Checkout and payment**
1. Client `POST /api/v1/checkout/orders` with `Idempotency-Key`. Server loads cart, revalidates items, recomputes prices/promotions/delivery, reserves stock with conditional updates, creates order `pending_payment` + payment `initiated`, all in one transaction.
2. Server calls `provider.createPayment()` (timeout 10 s) and returns `{ orderNumber, redirectUrl }`. Guests also receive the order-access cookie `__Host-mg_oa` (ADR-019).
3. Customer pays on the provider page; provider calls `POST /api/v1/payments/webhooks/{provider}`. The handler verifies the signature and records the event (Tx A). It then applies the transition through the state machine (Tx B): `paid` → order `confirmed`, stock reservation converted to sale; `failed`/`cancelled` → release. A verified `paid` for an `expired`/`cancelled`/`failed` attempt marks the payment `paid`, flags the order for review and alerts; it never auto-confirms (ADR-017).
4. Browser returns to the order result page (storefront paths are defined by the MG-013 information architecture). The page polls `GET /api/v1/orders/{number}/status` with the customer session or the order-access cookie; the redirect itself never changes state.
5. Job `payments.reconcile` queries the provider for payments still pending after 15 min. Job `orders.expire-reservations` releases unpaid reservations after the configured timeout; before expiring an order with an open online attempt, it calls `fetchStatus` once (ADR-017).

**Admin mutation:** handler → `requirePermission` → Zod parse → module function in a transaction (business change + audit row + `catalog.item.changed` job) → `revalidateTag()` for affected public pages → 200 with new `ETag`.

## 6. Payment provider abstraction (ADR-006)

```ts
interface PaymentProvider {
  readonly id: string;                       // 'sandbox' | '<provider>'
  createPayment(i: CreatePaymentInput): Promise<{ providerRef: string; redirectUrl: string }>;
  verifyWebhook(req: { headers: Headers; rawBody: Uint8Array }): Promise<ProviderEvent>; // throws on invalid signature
  fetchStatus(providerRef: string): Promise<ProviderPaymentStatus>;
  refund?(i: { providerRef: string; amountMinor: number; idempotencyKey: string }): Promise<RefundResult>;
}
// CreatePaymentInput: paymentId, orderNumber, amountMinor, currency 'AZN', description, returnUrl, callbackUrl, customer { email?, phone? }, idempotencyKey
// ProviderEvent: eventId, providerRef, status 'authorized'|'paid'|'failed'|'cancelled'|'refunded', amountMinor, occurredAt, raw (stored redacted)
```

- Adapters live in `src/server/payments/providers/<id>/`, registered by `PAYMENT_PROVIDER`. Credentials come only from env vars.
- **Sandbox adapter**: `redirectUrl` points to a sandbox page under the storefront (`/odenis/sandbox/{paymentId}` unless the MG-013 IA defines another slug), labelled "TEST ÖDƏNİŞ — pul çıxılmır", with Approve / Decline / Cancel / Timeout. The choice enqueues a job (or, when `JOBS_ENABLED=false` as in sandbox-dev, runs synchronously) that builds an HMAC-signed event and passes it to the same `verifyWebhook` → state-machine path real providers use. Payments made through it get `is_test = true`. The sandbox is allowed only when `APP_ENV` is `development`, `test` or `staging`. With `APP_ENV=production`, startup fails, and no flag overrides this (ADR-019).
- The amount in every event is compared with the stored payment amount; mismatch → payment `failed_verification` + alert log, never `paid`.

## 7. Authentication and sessions (ADR-005, amended by ADR-016/018/019)
- Two realms with separate tables and cookies:
  - **customers**: `__Host-mg_session`, SameSite=Lax, 30-day sliding, absolute 90 days.
  - **staff**: `__Host-mg_staff`, SameSite=Strict, idle 30 min, absolute 12 h, TOTP mandatory, set only on the admin host (ADR-016).
  - A staff account never authenticates on the storefront and vice versa.
- Session token: 32 random bytes, base32; the DB stores only SHA-256(token). Rotation on login and on the partial→full (TOTP) transition. Revocation on logout, password change/reset, staff disable and 2FA reset.
- Passwords: argon2id (m=19456 KiB, t=2, p=1 minimum per OWASP), rehash on parameter change; common-password list check; customers 10–128, staff 12–128 characters.
- Login lockout: 5 failures/15 min per normalised email → 15-min lock. Keyed by email hash in `rate_limits` for existing and unknown emails alike (enumeration-safe).
- Email-link tokens (verify, reset, invite, email change) travel in the URL fragment and are consumed only by POST.
- Staff lifecycle (ADR-018):
  - No seeded staff credentials. The first Owner comes from `npm run staff:bootstrap`; break-glass recovery uses `npm run staff:recover`.
  - Staff password reset needs the email token **and** a TOTP or recovery code.
  - Sensitive actions need a step-up TOTP within 10 min.
- CSRF: cookies are SameSite. Additionally, every non-GET `/api/v1` request must carry `Origin` equal to `ADMIN_ORIGIN` (for `/api/v1/admin/**`) or `APP_ORIGIN` (all other routes), plus `Content-Type: application/json` (multipart only on upload endpoints); otherwise 403.
- Guest order access: DB-stored random token in the `__Host-mg_oa` cookie (7 d after checkout, 1 h after lookup), never in a URL.
- Authorization:
  - Customers: object ownership checks in modules.
  - Staff: code-defined permissions grouped into DB roles (`api-contracts.md` §4). The Owner role implicitly holds the full catalog.
- Rate limits: one `RateLimiter` interface. PostgreSQL fixed-window counters (`rate_limits`) for security buckets (fail closed). A bounded in-process store for public GET buckets (fail open). Limits in `api-contracts.md` §3.

## 8. Media storage (ADR-009)
`MediaStorage { put(key, bytes, contentType); delete(key); publicUrl(key) }`. Adapter `local` writes to `MEDIA_ROOT` (Docker volume).

Upload pipeline: size/type check by magic bytes → sharp decode (pixel limit) → strip metadata → variants 320/640/960/1440/2048 px (never above the source width) in AVIF + WebP, plus one re-encoded JPEG fallback at ≤ 1440 px. The original upload is never stored.

Key layout (ADR-020): key = path relative to `MEDIA_ROOT`, `<sha256-of-upload, 2 hex>/<assetId>-<width>.<avif|webp|jpg>`; file = `MEDIA_ROOT/<key>`; URL = `/media/<key>` (immutable). Caddy serves `/media/*` from the volume (only these three extensions) with `Cache-Control: public, max-age=31536000, immutable`. In `next dev`, a dev-only route handler serves the same paths. An S3-compatible adapter is a later, additive change.

## 9. Search and the future RAG seam (ADR-007)
- `CatalogSearch` interface (`src/server/search/index.ts`): `search(req) → { items, facets, nextCursor, meta }`, `suggest(req)`. Storefront pages, discovery, and `/api/v1/search` depend only on this interface.
- Current implementation `PostgresCatalogSearch`: each sellable item (product, curated box) has `search_text` built by one function `buildSearchDocument(item)` from name, description, category path, attribute values, SKU; text normalised by `normalizeAz` (Azerbaijani case rules İ/i, I/ı; fold ə→e, ş→s, ç→c, ğ→g, ı→i, ö→o, ü→u). A stored `tsvector` (`simple` config) + GIN index and a `pg_trgm` GIN index on normalised names serve ranking and typo tolerance. Updated in the same transaction as the item write.
- Verified on PGlite 0.6.2: `unaccent` does not fold `ə` and `lower('İSMAYIL')` yields `ismayil`, so normalisation must stay in application code (one implementation used for both documents and queries).
- **Seam for the AI phase (not implemented now):** (1) clean structured metadata — typed attributes, locale-keyed text, alt texts — is the retrieval corpus; (2) `buildSearchDocument` is the single source of item text for later chunking; (3) `catalog.item.changed` jobs are already emitted for every catalog mutation, so a future embedding indexer subscribes without touching catalog code; (4) a future `HybridCatalogSearch` (lexical + vector with fusion) implements the same interface, selected by config, with lexical as fallback; (5) PostgreSQL keeps the option of `pgvector` in the same database. No embeddings, vector columns, LLM calls, or AI endpoints are built in this phase.

## 10. Background jobs (ADR-008)
pg-boss runs inside the app process when `JOBS_ENABLED=true` (started from `instrumentation.ts`, Node runtime only, stopped on `SIGTERM`). Its schema `pgboss` is created and migrated by `db:migrate` (as `mg_owner`). The app starts pg-boss with schema migration disabled, so the runtime role does no DDL; the M0 spike confirms this (ADR-020). Queues: `email.send`, `orders.expire-reservations` (cron 1 min), `payments.reconcile` (cron 5 min), `payments.sandbox-deliver`, `catalog.item.changed`, `sessions.cleanup` (daily), `rate-limits.cleanup` (hourly). Jobs that must not be lost are enqueued inside the business transaction (pg-boss `db` option bound to the Drizzle transaction; the M0 spike verifies this, fallback: an `outbox` table drained by a 5-second job). Handlers are idempotent; retries with exponential backoff; dead letters visible in admin (later).

## 11. Caching
Every HTML route is rendered per request because the CSP nonce must be fresh (ADR-019). Caching is therefore data caching. Public catalog/content reads use Next.js 16 cache (`'use cache'` + `cacheTag`) keyed by entity tags (`product:<id>`, `category:<id>`, `home`, `nav`), invalidated by `revalidateTag` after admin mutations. Personalised data (cart, account, prices with coupons, admin) is never cached. HTML is never shared-cached (nonce). Single instance → default in-memory cache handler; a shared handler is needed only if the app scales to several instances.

## 12. Observability
pino JSON logs to stdout (route template, status, duration, request id, pseudonymous actor id; redaction of secrets/PII). `x-request-id` generated in `proxy.ts` if absent, echoed in responses and problem details. Health: `/api/health/live`, `/api/health/ready`. Job failures logged at `error`. Error tracking/metrics services are deferred (paid or self-hosted); log-based alerting via the host is documented in the runbook. ADR-021 adds the DB log store `ops.app_log` (insert-only for `mg_app`, same SEC-52 redaction, never blocks a request) and the consent-gated customer-event store `analytics.event` (pseudonymous ids, role `mg_analytics`), with daily purge jobs `ops.purge-logs` and `analytics.purge-events`.

## 13. Security architecture summary
Server-side authority for prices, stock, discounts, payment and order state; Zod validation at every boundary with explicit length/size limits; object-level authorization in modules; CSP with nonces and no inline scripts without nonce; no raw HTML from admin content; parameterised SQL only (Drizzle; `sql` template, never string concatenation); secrets only in env vars; DB app role without DDL rights in production and without UPDATE/DELETE on `audit_log`; dependency, secret, and image scanning in CI. Threat model and requirements: `docs/security/threat-model.md`, `security-requirements.md` (MG-016); architecture responses to its recommendations: ADR-016…ADR-020.

## 14. ADR index
| ID | Title |
|---|---|
| [ADR-001](adr/ADR-001-modular-monolith.md) | Modular monolith on one Next.js app and one PostgreSQL database |
| [ADR-002](adr/ADR-002-runtime-language-framework.md) | Node.js 26, TypeScript 6.0, Next.js 16, React 19, npm |
| [ADR-003](adr/ADR-003-database-orm-migrations.md) | PostgreSQL 18, Drizzle ORM + drizzle-kit, PGlite for in-process tests |
| [ADR-004](adr/ADR-004-api-style.md) | REST `/api/v1` over a service layer; Zod contracts; OpenAPI generated |
| [ADR-005](adr/ADR-005-authentication-sessions-rbac.md) | Own DB-session auth, two realms, staff TOTP, permission-based RBAC |
| [ADR-006](adr/ADR-006-payment-provider-abstraction.md) | Payment provider interface with sandbox adapter |
| [ADR-007](adr/ADR-007-search-and-rag-seam.md) | PostgreSQL FTS + trigram search behind `CatalogSearch`; RAG seam |
| [ADR-008](adr/ADR-008-background-jobs.md) | pg-boss jobs inside the app process |
| [ADR-009](adr/ADR-009-media-storage.md) | Media on a local volume via `MediaStorage`, sharp variants |
| [ADR-010](adr/ADR-010-frontend-ui-i18n.md) | CSS Modules + tokens, React Aria Components, next-intl, Markdown content |
| [ADR-011](adr/ADR-011-testing-stack.md) | Vitest + PGlite, Playwright + axe, Lighthouse CI |
| [ADR-012](adr/ADR-012-deployment-ci-operations.md) | Docker Compose on one host, GitHub Actions, pg_dump backups, pino |
| [ADR-013](adr/ADR-013-money-locale-text.md) | Integer qəpik AZN, `az` locale, Azerbaijani text normalisation |
| [ADR-014](adr/ADR-014-transactional-email.md) | `Mailer` interface, file adapter in dev, SMTP in prod |
| ADR-015 | Physical schema decisions from the MG-015 review (entry in `DECISIONS.md` only) |
| [ADR-016](adr/ADR-016-admin-origin.md) | Admin served on a separate origin by the same app |
| [ADR-017](adr/ADR-017-late-payment-order-review.md) | Late/duplicate payments recorded as `paid` and flagged for review |
| [ADR-018](adr/ADR-018-staff-account-lifecycle.md) | Staff bootstrap/recovery CLIs, TOTP-gated reset, step-up, password length |
| [ADR-019](adr/ADR-019-session-token-config-refinements.md) | Order-access cookie, session lifetimes, email-link tokens, lockout, secrets, sandbox guard, CSP rendering, rate-limit stores, gift-message limit |
| [ADR-020](adr/ADR-020-migrate-image-media-layout-pgboss-schema.md) | Migrate/ops image target, media key layout, pg-boss schema ownership |
| [ADR-021](adr/ADR-021-db-logging-and-customer-events.md) | DB log store and consented customer-event store (accepted) |
| [ADR-022](adr/ADR-022-english-locale-taxonomy-facets-age-restriction.md) | `en` locale (`/en` prefix, translation tables, fallback), Brand + brand/price facets, builder picker via `/products`, single gifts vs boxes, age-restricted categories with checkout attestation (proposed) |
