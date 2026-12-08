# MAĞARA — Product Backlog

- Status: Draft for Team Lead acceptance (MG-012), 2026-12-08. The Team Lead turns milestones into `MG-NNN` task files; story IDs (`S-xx.y`) are referenced in task acceptance criteria.
- Requirements: [requirements.md](requirements.md). Defaults for missing inputs: [open-questions.md](open-questions.md). Architecture and API: [../architecture/](../architecture/overview.md).
- Priority: milestones are delivered in order; each is independently verifiable and leaves `main` releasable. Within a milestone, stories are listed in implementation order.
- Definition of done (every story): server-side validation and authorization; unit + integration tests; API contract updated; Azerbaijani UI strings in catalog; a11y checks pass; audit log for admin mutations; docs updated; verified by the named verifier (never the implementer).

## Milestones

| Milestone | Goal | Implement | Verify |
|---|---|---|---|
| M0 Foundation | Runnable skeleton: repo, tooling, DB + migrations, CI, Docker, health, logging, errors, seed framework | devops-engineer, backend-engineer, frontend-engineer, database-administrator | code-reviewer, qa-engineer |
| M1 Identity and admin shell | Staff auth + TOTP + RBAC + audit log + admin shell; customer registration/login/reset | backend-engineer, frontend-engineer, database-administrator | security-engineer, qa-engineer |
| M2 Catalog | Categories, attributes, products, variants, media, inventory (admin) + storefront listing/PDP | backend, frontend, DBA | qa-engineer, code-reviewer |
| M3 Search and discovery | Search, facets, admin-configured discovery flow | backend, frontend, seo-engineer | qa-engineer |
| M4 Gift boxes | Packaging, curated boxes, custom box builder | backend, frontend | qa-engineer |
| M5 Cart, delivery, checkout | Cart, delivery config, checkout, order placement, stock reservation | backend, frontend, DBA | qa-engineer, security-engineer |
| M6 Payments | Provider abstraction, sandbox adapter, webhooks, payment admin | backend | security-engineer, qa-engineer |
| M7 Accounts and order operations | Customer account, order history/tracking, admin orders/customers/delivery, emails | backend, frontend | qa-engineer |
| M8 Promotions | Promotion engine, coupons, admin | backend, frontend | qa-engineer, code-reviewer |
| M9 Content and SEO | Homepage blocks, CMS pages, navigation, sitemap, structured data | frontend, backend, seo-engineer | qa-engineer, seo-engineer (review only of others' work) |
| M10 Analytics | Real-data dashboard and reports | backend, frontend | qa-engineer |
| M11 Production readiness | Security test, perf, a11y, cross-browser, backup/restore drill, runbooks, acceptance | devops, documentation-agent, all fixers | security-engineer, qa-engineer, code-reviewer |

Visual design review (ui-ux-designer, real browser) is part of verification for M2–M10 storefront/admin UI.

---

## M0 — Foundation

**E0 Platform**
- **S0.1 Repository scaffold** per `architecture/repo-structure.md`. AC: `npm ci && npm run lint && npm run typecheck && npm test` pass on a clean clone; Node 26 enforced via `engines` + `.nvmrc`; `NEXT_TELEMETRY_DISABLED=1` set in scripts.
- **S0.2 Configuration.** AC: `src/server/config.ts` validates all env vars with Zod at startup and exits non-zero with a list of missing keys (values never printed); `.env.example` documents every key with placeholders.
- **S0.3 Database + migrations.** AC: Drizzle schema + drizzle-kit migrations; `npm run db:migrate` applies to PostgreSQL 18 and to PGlite; migration test creates an empty DB and migrates to head in CI.
- **S0.4 Error and logging baseline.** AC: every `/api/v1` error is RFC 9457 `application/problem+json` with `requestId`; unknown errors return 500 without internal detail; pino JSON logs include request id, route, status, latency; redaction list covers `password`, `token`, `authorization`, `cookie`, `email`, `phone`.
- **S0.5 Health endpoints.** AC: `GET /api/health/live` 200 without DB; `GET /api/health/ready` 200 only when DB reachable and migrations at head, else 503.
- **S0.6 Security headers.** AC: CSP with per-request nonce, HSTS (prod), `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`; verified by integration test on a page and an API response.
- **S0.7 Demo seed framework.** AC: `npm run db:seed` refuses to run when `APP_ENV=production`; all seeded records have `is_demo=true` and visible `[DEMO]` names; idempotent.
- **S0.8 Docker and compose.** AC: multi-stage Dockerfile (non-root, standalone Next output); `compose.yaml` with app, postgres:18, caddy; app container healthy with `docker compose up` (run by owner); image has OCI labels.
- **S0.9 CI pipeline** (GitHub Actions). AC: stages per `architecture/testing-strategy.md` §5; actions pinned by SHA; fails on lint, type, test, audit (high+), secret scan, build.
- **S0.10 Design tokens and base layout.** AC: `tokens.css` from `docs/design/` imported globally; self-hosted fonts; storefront and admin layout shells render; axe clean.
- **S0.11 i18n baseline.** AC: next-intl with `az` messages; no hardcoded UI strings in components (lint rule or test); `<html lang="az">`; money/date formatters with tests (`1234.5` → designed AZN format; `Asia/Baku`).
- **S0.12 Azerbaijani text utilities.** AC: `normalizeAz` (case fold with İ/ı rules, diacritic fold) and `slugifyAz` with property-based tests (idempotent, ASCII output for slugs).

## M1 — Identity and admin shell

**E1 Staff identity and RBAC**
- **S1.1 Staff login with TOTP.** AC: email+password then TOTP; first login forces TOTP enrolment; 5 failed attempts per account per 15 min → temporary lock; generic error text; session cookie `__Host-mg_staff`, HttpOnly, Secure, SameSite=Strict; idle 30 min / absolute 12 h.
- **S1.2 Permissions and roles.** AC: permission catalog in code (`api-contracts.md` §4); roles CRUD; every admin endpoint declares a required permission; test enumerates all admin routes and fails if one lacks a declaration; cannot remove the last Owner.
- **S1.3 Staff user management.** AC: invite (one-time link, 72 h), disable, reset 2FA, change role; disabling revokes all sessions immediately.
- **S1.4 Audit log.** AC: every admin mutation writes actor, permission, action, entity type/id, redacted before/after, request id, IP, timestamp in the same transaction; app DB role cannot UPDATE/DELETE audit rows; viewer with filters (permission `audit.read`).
- **S1.5 Admin shell.** AC: navigation shows only permitted sections; `noindex`; 403 page; session expiry redirects to login preserving target.

**E2 Customer identity**
- **S1.6 Registration.** AC: email, password (min 10 chars, breached/common-password check against a local list), name, phone optional, terms acceptance, marketing consent unchecked by default; verification email sent; duplicate email gives the same response as success.
- **S1.7 Login/logout.** AC: cookie `__Host-mg_session` (SameSite=Lax); rate limit per IP and per account; session rotation on login; logout invalidates server-side.
- **S1.8 Password reset.** AC: single-use token (hashed at rest, 1 h); all sessions revoked after reset; same response for unknown emails.
- **S1.9 Email verification.** AC: single-use token, 24 h; resend rate-limited.

## M2 — Catalog

**E3 Catalog administration**
- **S2.1 Categories.** AC: tree CRUD with ordering, slug unique among siblings, publish state; cannot delete a category with products (must reassign); audit logged.
- **S2.2 Attributes.** AC: types single/multi-select, number+unit, boolean, text; option ordering; flags filterable/discovery/PDP; deleting an attribute in use is blocked.
- **S2.3 Products and variants.** AC: product with ≥ 1 variant (SKU unique, price ≥ 0 in qəpik, compare-at > price or empty); draft/published/archived; publish requires name, slug, primary category, ≥ 1 image, price; optimistic concurrency (`If-Match`) on edit.
- **S2.4 Media upload.** AC: JPEG/PNG/WebP only (magic-byte check), ≤ 10 MB, ≤ 40 MP; re-encoded to AVIF/WebP variants, EXIF stripped; alt text required (az) before publish; ordering.
- **S2.5 Inventory.** AC: on-hand per SKU; adjustments require reason and are audited; `available = on_hand − reserved` never negative (DB check); low-stock list uses threshold setting.

**E4 Storefront catalog**
- **S2.6 Category listing.** AC: SSR; breadcrumbs; sort options; keyset pagination; only published items; empty state; canonical URL; JSON-LD BreadcrumbList.
- **S2.7 Product detail page.** AC: variant selection updates price/availability without full reload; out-of-stock variant not addable; JSON-LD Product/Offer with AZN; 404 for unpublished.
- **S2.8 Catalog index pages** for products and gift boxes (boxes listing shell; data arrives in M4). AC: meets NFR-04 budgets in Lighthouse CI.

## M3 — Search and discovery

**E5 Search**
- **S3.1 Search API and page.** AC: query 1–100 chars; matches name/description/attributes/category/SKU; `hediyye` finds `hədiyyə`; one-letter typos in words of ≥ 5 letters still match (trigram similarity threshold, tuned on seed data); results ranked; `noindex`; zero-result page suggests categories; rate-limited.
- **S3.2 Suggestions.** AC: ≤ 8 suggestions within p95 150 ms on seed data; keyboard accessible combobox.
- **S3.3 Search seam.** AC: storefront and API use only `CatalogSearch` interface (lint boundary); contract test suite runs against the Postgres implementation.

**E6 Facets and discovery**
- **S3.4 Facet configuration.** AC: per-category facet list and order configurable; facet counts correct against filtered set (tested).
- **S3.5 Discovery flow admin.** AC: ordered steps (attribute / category set / price bands), option order, active flag, preview; audit logged.
- **S3.6 Discovery storefront.** AC: step-by-step UI with back/skip; result count shown per step; resulting URL is shareable; results identical to equivalent listing filters.

## M4 — Gift boxes

**E7 Packaging and curated boxes**
- **S4.1 Packaging options.** AC: name, images, capacity (slots), price, SKU with stock; builder-visible flag.
- **S4.2 Curated gift boxes.** AC: components (variant + qty) + packaging + own price; availability = all components and packaging available; PDP-like detail page with contents list.
**E8 Custom box builder**
- **S4.3 Builder API.** AC: server validates eligibility flag, capacity, quantity limits, stock; price = packaging + items (+ promotions later); returns structured validation errors per item.
- **S4.4 Builder UI.** AC: choose packaging → add items → message → review; capacity indicator; works with keyboard and screen reader; adds one cart line with children.

## M5 — Cart, delivery, checkout

**E9 Cart**
- **S5.1 Cart API.** AC: guest cart by opaque cookie id; customer cart merged at login (quantities summed, capped); every read revalidates price/stock and returns line-level issues; max 50 lines, max qty per line setting.
**E10 Delivery configuration**
- **S5.2 Zones, methods, rates.** AC: CRUD zones (city/district list), methods (courier/pickup), flat price per zone, free-over threshold, active flags; quote endpoint returns available methods for an address.
**E11 Checkout and orders**
- **S5.3 Checkout.** AC: steps contact → address → delivery → payment → review; `POST /api/v1/orders` requires `Idempotency-Key`; totals recomputed server-side; price change since cart → 409 with updated cart; guest checkout follows setting.
- **S5.4 Stock reservation.** AC: reservation in the order transaction with conditional update (no oversell under 50 concurrent orders for last unit — CI test on PostgreSQL); expiry job releases after setting timeout and marks order `expired`.
- **S5.5 Order record.** AC: order number per setting; lines snapshot name, SKU, unit price, discounts, tax setting; addresses snapshotted; state machine per `domain-model.md` §4 enforced in one module with tests for every allowed/forbidden transition.

## M6 — Payments

**E12 Payment integration**
- **S6.1 Provider abstraction.** AC: `PaymentProvider` interface (`architecture/overview.md` §6); adapters registered by config; unknown provider fails at startup.
- **S6.2 Sandbox adapter.** AC: hosted sandbox page clearly labelled "TEST PAYMENT – no money is charged" lets the tester choose approve/decline/cancel/timeout; result delivered through the same signed webhook path as real providers; orders paid via sandbox carry `is_test=true` and are excluded from analytics by default; refused in production without explicit flag.
- **S6.3 Webhook handling.** AC: signature verified; idempotent by provider event id; out-of-order events handled; payment state changes only via webhook or server status query; browser return page polls order status.
- **S6.4 Reconciliation job.** AC: pending payments older than N minutes are queried from the provider; outcome logged and audited.
- **S6.5 Payment admin.** AC: payment attempts and events visible on order; refund recorded (via adapter when supported, else manual record with reason); permission `payments.refund`.

## M7 — Accounts and order operations

**E13 Customer account**
- **S7.1 Profile and addresses.** AC: CRUD addresses (max 10), default address; password change requires current password and revokes other sessions.
- **S7.2 Order history and tracking.** AC: list/detail with status timeline; object-level authorization (customer A cannot read B's order, tested); guest lookup by order number + email with rate limit.
- **S7.3 Account deletion.** AC: request → anonymises PII, keeps order financial data, revokes sessions; audited.
**E14 Order operations (admin)**
- **S7.4 Orders admin.** AC: list filters (status, payment, delivery, date, number, customer); detail; allowed transitions only; cancel releases stock; internal notes.
- **S7.5 Delivery status.** AC: statuses per domain model; tracking note; customer timeline updates; email on shipped/delivered.
- **S7.6 Customers admin.** AC: search by name/email/phone; view orders; disable; PII export only with `customers.export`.
**E15 Notifications**
- **S7.7 Transactional emails.** AC: templates in Azerbaijani for FR-18 events; sent by jobs (retry with backoff); file adapter in dev; no PII in logs.

## M8 — Promotions
- **S8.1 Promotion engine.** AC: types per Q-11 default; validity window in `Asia/Baku`; min order; usage limits enforced atomically; stacking rule; per-line allocation with rounding tests (property-based: totals never negative, sum of line discounts = order discount).
- **S8.2 Coupons.** AC: case-insensitive codes; rate-limited validation; usage counted only when order is paid; released on cancel/expiry.
- **S8.3 Promotions admin.** AC: CRUD, schedule, usage report from real orders; audited.
- **S8.4 Storefront display.** AC: compare-at/discounted prices on listing/PDP for automatic promotions; cart shows applied promotion and savings.

## M9 — Content and SEO
- **S9.1 Homepage blocks.** AC: typed blocks (hero, collection, category tiles, banner, rich text) validated by schema; ordering; schedule; preview; cache revalidated on publish.
- **S9.2 Pages.** AC: Markdown with raw HTML disabled; slug; SEO fields; legal pages seeded as "draft – not legal text".
- **S9.3 Navigation and footer.** AC: editable menus; contact settings from Q-01.
- **S9.4 Technical SEO.** AC: `sitemap.xml` from DB (published only), `robots.txt` (admin, search, cart, account disallowed), canonical rules for filter params, JSON-LD Organization; Lighthouse SEO ≥ 95 on key templates.
- **S9.5 Error pages.** AC: designed 404/500 in Azerbaijani; correct status codes.

## M10 — Analytics
- **S10.1 Metrics queries.** AC: revenue (paid, excluding test and refunded amounts), orders, AOV, by day/week/month in `Asia/Baku`; top products/boxes/categories; promotion usage; order status funnel; each metric has an integration test against fixture orders with hand-computed expected values.
- **S10.2 Dashboard UI.** AC: date range; empty states; no placeholder numbers; CSV export with `analytics.export`.

## M11 — Production readiness
- **S11.1 Security testing.** AC: threat-model mitigations verified; authz matrix test; dependency and image scans clean of high/critical; DAST baseline (OWASP ZAP in CI) reviewed.
- **S11.2 Performance.** AC: Lighthouse CI budgets pass; k6 (or autocannon) load test at 20 req/s meets NFR-04 API targets on a production-like compose.
- **S11.3 Accessibility and cross-browser.** AC: axe zero serious/critical; manual keyboard/screen-reader pass; Playwright on Chromium, Firefox, WebKit + mobile viewports.
- **S11.4 Backup and restore drill.** AC: restore latest dump into a fresh instance, app passes smoke test; measured RPO/RTO recorded.
- **S11.5 Runbooks and docs.** AC: deploy, rollback, restore, rotate secrets, incident; HANDOFF updated.
- **S11.6 Go-live checklist.** AC: all go-live blockers in `open-questions.md` answered; demo data purged; sandbox payment disabled; owner acceptance.

## Traceability (brief → stories)

| Brief item | Stories |
|---|---|
| §3 Homepage | S9.1, S0.10 |
| §3 Product and gift box catalogs | S2.6, S2.8, S4.2 |
| §3 Categories and subcategories | S2.1, S2.6 |
| §3 Product detail pages | S2.7 |
| §3 Gift box detail pages | S4.2 |
| §3 Guided gift discovery and filtering | S3.4–S3.6 |
| §3 Custom gift box creation | S4.3, S4.4 |
| §3 Traditional product search | S3.1–S3.3 |
| §3 Shopping cart | S5.1 |
| §3 Checkout | S5.3–S5.5 |
| §3 Online payment integration | S6.1–S6.5 |
| §3 Delivery management | S5.2, S7.5 |
| §3 Registration and authentication | S1.6–S1.9 |
| §3 Customer accounts | S7.1, S7.3 |
| §3 Order history and tracking | S7.2 |
| §3 Discounts and promotions | S8.1–S8.4 |
| §3 Informational and legal pages | S9.2, S9.3 |
| §3 Administration panel | M1–M10 admin stories |
| §6 Products, images, prices, variants | S2.3, S2.4 |
| §6 Categories and subcategories | S2.1 |
| §6 Product attributes | S2.2 |
| §6 Gift boxes and packaging | S4.1, S4.2 |
| §6 Discovery filters and sequence | S3.4, S3.5 |
| §6 Inventory and stock | S2.5, S5.4 |
| §6 Customers | S7.6 |
| §6 Orders | S7.4 |
| §6 Payment statuses | S6.5 |
| §6 Delivery statuses | S7.5 |
| §6 Discounts and campaigns | S8.3 |
| §6 Homepage and editable content | S9.1–S9.3 |
| §6 Administrative users and permissions | S1.2, S1.3 |
| §6 Sales and business analytics | S10.1, S10.2 |
| §6 AuthN, RBAC, audit logging | S1.1–S1.5 |
| §12 Docker, CI/CD, backups, migrations | S0.3, S0.8, S0.9, S11.4 |
