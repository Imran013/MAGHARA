# MAĞARA — API Contracts (v1)

- Status: Proposed (MG-012, 2026-12-08). Style decided in ADR-004; standards in the `api-design-standards` skill.
- Source of truth after M0: Zod schemas in `src/contracts/**` → generated `docs/architecture/openapi.json`. This document is the catalog and the rules; field-level schemas are written by the backend engineer per story (contract first, then implementation).

## 1. Conventions
| Topic | Rule |
|---|---|
| Base path | `/api/v1`; health `/api/health/live|ready` |
| Format | JSON, `camelCase`, UTF-8; request body max 64 KB (uploads: multipart, 10 MB) |
| IDs | opaque strings (UUIDv7); human order numbers in `orderNumber` |
| Money | `{ "amountMinor": 12350, "currency": "AZN" }` |
| Time | ISO 8601 UTC (`2026-12-08T10:00:00Z`); clients display in `Asia/Baku` |
| Text | storefront responses return the `az` value; admin translatable fields are objects `{ "az": "…" }` |
| Errors | RFC 9457 `application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, `requestId`, optional `errors[{pointer, code, message}]` |
| Validation | malformed JSON 400; schema/semantic failure 422; unknown fields on writes rejected |
| Auth failures | 401 not authenticated; 403 missing permission; 404 for other customers' resources (no existence leak) |
| Pagination | `?limit=&cursor=` → `{ items, nextCursor }`; default 24, max 100 (admin max 200); cursors HMAC-signed |
| Sorting/filtering | `?sort=price,-createdAt` from per-endpoint allowlists; filters as explicit params |
| Concurrency | admin GET returns `ETag`; PATCH/PUT/DELETE need `If-Match` → 412 on mismatch; PATCH = JSON Merge Patch |
| Idempotency | `Idempotency-Key` (UUID) **required** on: place order, initiate payment, refund, staff invite; 24 h replay window; same key + different body → 422 `idempotency-key-reused` |
| CSRF | non-GET requires `Origin` = `APP_ORIGIN` and JSON content type (multipart only on media upload) → else 403 `csrf-rejected` (webhooks exempt; signature-verified instead) |
| Tracing | `x-request-id` echoed; `traceparent` accepted and propagated to logs |
| Caching | public catalog GETs `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`; anything with a session `private, no-store` |
| Timeouts | inbound deadline 15 s; DB statement timeout 5 s (reports 30 s); payment provider 10 s; SMTP 15 s (in jobs) |

### Problem types (stable slugs)
`validation`, `malformed-request`, `unauthenticated`, `forbidden`, `not-found`, `conflict`, `version-mismatch`, `invalid-state-transition`, `idempotency-key-reused`, `rate-limited`, `csrf-rejected`, `cart-changed` (prices/stock changed; body contains the updated cart), `out-of-stock`, `promotion-not-applicable`, `payment-provider-unavailable`, `payment-verification-failed`, `two-factor-required`, `account-locked`, `internal`.

## 2. Authentication groups
| Group | Who | Mechanism |
|---|---|---|
| `public` | anyone | none; rate-limited by IP |
| `cart` | guest or customer | guest cart cookie `__Host-mg_cart` (opaque) or customer session |
| `customer` | logged-in customer | `__Host-mg_session` |
| `staff:<permission>` | staff with permission | `__Host-mg_staff` + 2FA-verified session + permission |
| `webhook` | payment provider | provider signature (no cookies) |

## 3. Rate limits (initial; configurable)
| Endpoint | Limit |
|---|---|
| customer login | 10/min per IP; 5 failures/15 min per account → 15 min lock |
| staff login + TOTP | 5/min per IP; 5 failures/15 min per account → lock + audit |
| register, password reset request, verify resend | 5/hour per IP and per email |
| guest order lookup | 10/hour per IP |
| coupon apply | 20/hour per cart |
| search, suggestions | 60/min per IP |
| place order | 10/hour per IP and per customer |
| all other public GET | 300/min per IP |

## 4. Staff permission catalog (code constants)
`catalog.read`, `catalog.write`, `catalog.publish`, `media.write`, `inventory.read`, `inventory.adjust`, `boxes.write`, `discovery.write`, `orders.read`, `orders.update`, `orders.cancel`, `payments.read`, `payments.refund`, `delivery.read`, `delivery.write`, `customers.read`, `customers.write`, `customers.export`, `promotions.read`, `promotions.write`, `content.write`, `settings.read`, `settings.write`, `analytics.read`, `analytics.export`, `staff.read`, `staff.manage`, `audit.read`.

Seeded roles (Q-10 defaults, editable): **Owner** (all); **Manager** (all except `staff.manage`, `settings.write`); **Catalog editor** (`catalog.*`, `media.write`, `boxes.write`, `discovery.write`, `inventory.*`, `content.write`); **Order operator** (`orders.*`, `payments.read`, `delivery.*`, `customers.read`, `inventory.read`); **Support** (`orders.read`, `payments.read`, `delivery.read`, `customers.read`).

## 5. Resource catalog

### 5.1 Storefront (public / cart)
| Method & path | Auth | Purpose | Story |
|---|---|---|---|
| GET `/categories` | public | category tree (published) | S2.6 |
| GET `/categories/{slug}` | public | category detail + facet config | S2.6 |
| GET `/products` | public | listing: `category`, `kind`, `attr.<code>=`, `priceMin/Max`, `inStock`, `sort`, cursor | S2.6, S3.4 |
| GET `/products/{slug}` | public | product / gift box detail incl. variants, availability, composition | S2.7, S4.2 |
| GET `/search` | public | `q` (1–100 chars), filters, cursor → items, facets, `meta.engine` | S3.1 |
| GET `/search/suggestions` | public | `q` → ≤ 8 suggestions | S3.2 |
| GET `/discovery` | public | active flow: steps + options | S3.6 |
| GET `/discovery/results` | public | selections → items (same shape as `/products`) | S3.6 |
| GET `/box-builder/packaging` | public | builder-visible packaging options | S4.3 |
| GET `/box-builder/items` | public | eligible items with filters | S4.3 |
| POST `/box-builder/validate` | public | packaging + items + message → validated config + price or `errors[]` | S4.3 |
| GET `/cart` | cart | cart with recomputed prices, issues, applied promotion | S5.1 |
| POST `/cart/lines` | cart | add variant or custom box line | S5.1, S4.4 |
| PATCH `/cart/lines/{lineId}` | cart | change quantity / gift message | S5.1 |
| DELETE `/cart/lines/{lineId}` | cart | remove line | S5.1 |
| PUT `/cart/coupon` · DELETE `/cart/coupon` | cart | apply/remove coupon | S8.2 |
| POST `/delivery/quote` | cart | address → available methods + prices | S5.2 |
| POST `/checkout/orders` | cart (+ `Idempotency-Key`) | place order; returns `orderNumber`, `paymentRedirectUrl` | S5.3, S6.1 |
| POST `/orders/{orderNumber}/payments` | cart/customer (+ `Idempotency-Key`) | retry payment for a `pending_payment` order | S6.3 |
| GET `/orders/{orderNumber}/status` | owner of order (session, or signed order-access token from checkout) | payment/order status for the return page | S6.3 |
| POST `/orders/lookup` | public | guest lookup: `orderNumber` + `email` → signed access token | S7.2 |
| GET `/pages/{slug}` · GET `/navigation` · GET `/home` | public | content | S9.1–S9.3 |

### 5.2 Customer auth and account
| Method & path | Auth | Purpose | Story |
|---|---|---|---|
| POST `/auth/register` | public | register; generic response | S1.6 |
| POST `/auth/login` · POST `/auth/logout` | public / customer | session | S1.7 |
| POST `/auth/password-reset` · POST `/auth/password-reset/confirm` | public | reset flow | S1.8 |
| POST `/auth/verify-email` · POST `/auth/verify-email/resend` | public / customer | verification | S1.9 |
| GET/PATCH `/account` | customer | profile, marketing consent | S7.1 |
| POST `/account/password` | customer | change password | S7.1 |
| GET/POST `/account/addresses` · PATCH/DELETE `/account/addresses/{id}` | customer | addresses | S7.1 |
| GET `/account/orders` · GET `/account/orders/{orderNumber}` | customer | history and detail with timeline | S7.2 |
| POST `/account/deletion` | customer | anonymise account | S7.3 |

### 5.3 Staff auth
| Method & path | Auth | Purpose | Story |
|---|---|---|---|
| POST `/admin/auth/login` | public | password step → `two-factor-required` | S1.1 |
| POST `/admin/auth/totp` · POST `/admin/auth/totp/enroll` · POST `/admin/auth/recovery` | partial staff session | 2FA steps | S1.1 |
| POST `/admin/auth/logout` · GET `/admin/auth/me` | staff | session, own permissions | S1.1, S1.5 |
| POST `/admin/auth/invite/accept` | public (token) | set password + enrol 2FA | S1.3 |

### 5.4 Admin (all `staff:<permission>`; every mutation audited)
| Resource | Endpoints | Permission (read / write) | Stories |
|---|---|---|---|
| Staff users | `/admin/staff` CRUD, `/admin/staff/{id}/disable`, `/admin/staff/{id}/reset-2fa`, POST `/admin/staff/invitations` | `staff.read` / `staff.manage` | S1.3 |
| Roles | `/admin/roles` CRUD, GET `/admin/permissions` | `staff.read` / `staff.manage` | S1.2 |
| Audit log | GET `/admin/audit-log` (filters actor, entity, action, date) | `audit.read` | S1.4 |
| Categories | `/admin/categories` CRUD, PUT `/admin/categories/order` | `catalog.read` / `catalog.write` | S2.1 |
| Attributes | `/admin/attributes` CRUD, `/admin/attributes/{id}/options` CRUD + order | `catalog.read` / `catalog.write` | S2.2 |
| Products | `/admin/products` CRUD, `/admin/products/{id}/variants` CRUD, POST `/admin/products/{id}/publish|unpublish|archive` | `catalog.read` / `catalog.write`, publish `catalog.publish` | S2.3 |
| Media | POST `/admin/media` (multipart), PATCH `/admin/media/{id}` (alt), DELETE | `media.write` | S2.4 |
| Inventory | GET `/admin/inventory` (low-stock filter), POST `/admin/inventory/{itemId}/adjustments`, GET `/admin/inventory/{itemId}/movements` | `inventory.read` / `inventory.adjust` | S2.5 |
| Packaging | `/admin/packaging` CRUD | `catalog.read` / `boxes.write` | S4.1 |
| Gift boxes | `/admin/gift-boxes` CRUD (composition) | `catalog.read` / `boxes.write` | S4.2 |
| Discovery | `/admin/discovery-flows` CRUD, `/admin/discovery-flows/{id}/steps` CRUD + order, `/admin/categories/{id}/facets` PUT | `catalog.read` / `discovery.write` | S3.4, S3.5 |
| Delivery | `/admin/delivery/zones`, `/admin/delivery/methods`, `/admin/delivery/rates`, `/admin/delivery/pickup-points` CRUD | `delivery.read` / `delivery.write` | S5.2 |
| Orders | GET `/admin/orders` (filters), GET `/admin/orders/{id}`, POST `/admin/orders/{id}/transitions`, POST `/admin/orders/{id}/notes`, POST `/admin/orders/{id}/cancel` | `orders.read` / `orders.update`, cancel `orders.cancel` | S7.4 |
| Delivery status | POST `/admin/orders/{id}/shipment/transitions`, PATCH `/admin/orders/{id}/shipment` | `delivery.write` | S7.5 |
| Payments | GET `/admin/orders/{id}/payments`, POST `/admin/payments/{id}/reconcile`, POST `/admin/payments/{id}/refunds` | `payments.read` / `payments.refund` | S6.5 |
| Customers | GET `/admin/customers`, GET `/admin/customers/{id}`, POST `/admin/customers/{id}/disable`, GET `/admin/customers/export` | `customers.read` / `customers.write`, export `customers.export` | S7.6 |
| Promotions | `/admin/promotions` CRUD, `/admin/promotions/{id}/coupons` CRUD/bulk, GET `/admin/promotions/{id}/usage` | `promotions.read` / `promotions.write` | S8.1–S8.3 |
| Content | `/admin/pages` CRUD, `/admin/home-blocks` CRUD + order, `/admin/navigation` PUT | `content.write` (read: any staff) | S9.1–S9.3 |
| Settings | GET/PATCH `/admin/settings` | `settings.read` / `settings.write` | FR-A16 |
| Analytics | GET `/admin/analytics/summary|sales|top-items|promotions|funnel|low-stock` (`from`, `to`, `granularity`), GET `/admin/analytics/export` | `analytics.read` / `analytics.export` | S10.1 |

### 5.5 Integrations and operations
| Method & path | Auth | Purpose |
|---|---|---|
| POST `/payments/webhooks/{provider}` | webhook signature | provider events (raw body preserved for signature) |
| GET `/api/health/live` · GET `/api/health/ready` | public (no details in body beyond status) | container/orchestrator checks |

## 6. Change policy
Additive changes are free; breaking changes need `/api/v2` for that resource group plus `Deprecation`/`Sunset` headers. CI runs a breaking-change diff of `openapi.json` against `main`.
