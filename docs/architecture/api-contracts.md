# MAĞARA — API Contracts (v1)

- Status: Accepted with ADR-004 (MG-012); updated 2026-12-08 by MG-025 for ADR-016…ADR-019 (admin origin, order-access cookie, staff reset/step-up, late payments, lockout, rate-limit stores); updated 2026-12-09 by MG-032 for ADR-022 (proposed: `en` locale, brand/price facets, builder picker via `/products`, age attestation). Standards in the `api-design-standards` skill.
- Source of truth after M0: Zod schemas in `src/contracts/**` → generated `docs/architecture/openapi.json`. This document is the catalog and the rules; field-level schemas are written by the backend engineer per story (contract first, then implementation).

## 1. Conventions
| Topic | Rule |
|---|---|
| Base path | `/api/v1`; health `/api/health/live|ready`. `/api/v1/admin/**` is served **only on `ADMIN_ORIGIN`**; every other `/api/v1/**` route only on `APP_ORIGIN`; wrong host → 404 (ADR-016) |
| Format | JSON, `camelCase`, UTF-8; request body max 64 KB (uploads: multipart, 10 MB) |
| IDs | opaque strings (UUIDv7); human order numbers in `orderNumber` |
| Money | `{ "amountMinor": 12350, "currency": "AZN" }` |
| Time | ISO 8601 UTC (`2026-12-08T10:00:00Z`); clients display in `Asia/Baku` |
| Text | storefront GETs take `locale` (`az`\|`en`, default `az`; query param only, no `Accept-Language` negotiation) and return that locale with per-field `az` fallback plus `contentLocale`; detail responses add `alternates { az, en \| null }` (ADR-022). Admin translatable fields are objects `{ "az": "…", "en": "…" \| null }` (`az` required; `en: null` deletes the `en` translation). Problem `title`/`detail` stay English; the UI translates by `type`/`errors[].code`. Every free-text field has an explicit max; gift/card message max **200** characters (ADR-019) |
| Email locale | endpoints that send email (register, password reset request, verify resend, email change, place order) take optional `locale` (`az`\|`en`, enum) in the body; the email uses it (order emails: `orders.locale`; account emails: `preferredLocale`), default `az` (ADR-022 §1.8) |
| Errors | RFC 9457 `application/problem+json` with `type`, `title`, `status`, `detail`, `instance`, `requestId`, optional `errors[{pointer, code, message}]` |
| Validation | malformed JSON 400; schema/semantic failure 422; unknown fields on writes rejected |
| Auth failures | 401 not authenticated; 401 `two-factor-required` when a step-up route lacks a TOTP verification within 10 min; 403 missing permission; 404 for other customers' resources (no existence leak) |
| Pagination | `?limit=&cursor=` → `{ items, nextCursor }`; default 24, max 100 (admin max 200); cursors HMAC-signed |
| Sorting/filtering | `?sort=price,-createdAt` from per-endpoint allowlists; filters as explicit params |
| Concurrency | admin GET returns `ETag`; PATCH/PUT/DELETE need `If-Match` → 412 on mismatch; PATCH = JSON Merge Patch |
| Idempotency | `Idempotency-Key` (UUID) **required** on: place order, initiate payment, refund, staff invite; 24 h replay window; same key + different body → 422 `idempotency-key-reused`; a replay is returned only to the same actor scope |
| CSRF | checked before body parsing. Non-GET requires `Origin` = `ADMIN_ORIGIN` for `/api/v1/admin/**` or `APP_ORIGIN` for all other routes; `Sec-Fetch-Site`, if present, = `same-origin`; JSON content type (multipart only on media upload) → else 403 `csrf-rejected` (webhooks exempt; signature-verified instead) |
| Tracing | `x-request-id` echoed; `traceparent` accepted and propagated to logs |
| Email-link tokens | links carry the token in the URL fragment (`#t=…`); the page POSTs it in the body; no GET endpoint consumes a token (ADR-019) |
| Caching | public catalog GETs `Cache-Control: public, s-maxage=60, stale-while-revalidate=300`; anything with a session `private, no-store` |
| Timeouts | inbound deadline 15 s; DB statement timeout 5 s (reports 30 s); payment provider 10 s; SMTP 15 s (in jobs) |

### Problem types (stable slugs)
`validation`, `malformed-request`, `unauthenticated`, `forbidden`, `not-found`, `conflict`, `version-mismatch`, `invalid-state-transition`, `idempotency-key-reused`, `rate-limited`, `csrf-rejected`, `cart-changed` (prices/stock changed; body contains the updated cart), `out-of-stock`, `age-attestation-required` (ADR-022), `promotion-not-applicable`, `payment-provider-unavailable`, `payment-verification-failed`, `two-factor-required`, `account-locked`, `internal`.

## 2. Authentication groups
| Group | Who | Mechanism |
|---|---|---|
| `public` | anyone | none; rate-limited by IP |
| `cart` | guest or customer | guest cart cookie `__Host-mg_cart` (opaque) or customer session |
| `order-access` | buyer of one order | customer session owning the order, or the `__Host-mg_oa` cookie bound to that order (`checkout` origin: 7 d, full detail; `lookup` origin: 1 h, masked view) (ADR-019) |
| `customer` | logged-in customer | `__Host-mg_session` |
| `staff:<permission>` | staff with permission | `__Host-mg_staff` (admin host only) + 2FA-verified session + permission; routes marked **step-up** also need a TOTP verification ≤ 10 min old |
| `webhook` | payment provider | provider signature (no cookies) |
| `analytics-consent` | visitor or customer with `analytics` consent in force (ADR-021) | `__Host-mg_vid` and/or customer session; consent resolved server-side from `consent_record` (never from the `__Host-mg_consent` cookie or the body) |

## 3. Rate limits (initial; configurable)
Store per ADR-019: **pg** = PostgreSQL `rate_limits` (fails closed → 503); **mem** = in-process bounded store (fails open). Over limit → 429 `rate-limited` with `Retry-After`. Keys use the trusted client IP and normalised identifiers.

| Endpoint | Limit | Store |
|---|---|---|
| customer login | 10/min per IP; 5 failures/15 min per normalised email (existing or not) → 15 min lock | pg |
| staff login + TOTP + step-up + recovery | 5/min per IP; 5 failures/15 min per normalised email → lock + audit | pg |
| register, password reset request (both realms), verify resend | 5/hour per IP and per email; resend also 1/min per account | pg |
| guest order lookup | 10/hour per IP; 5/hour per order number | pg |
| password change | 5/15 min per account (every attempt); 10/min per IP | pg |
| coupon apply | 20/hour per cart; 30/hour per IP | pg |
| place order, payment retry | 10/hour per IP and per customer | pg |
| order status polling | 60/min per order | mem |
| search, suggestions | 60/min per IP | mem |
| `/box-builder/validate` | 60/min per IP | mem |
| `GET /products`, `GET /search` with facets (first page, no cursor) (ADR-022) | 120/min per IP (the `search` limit above also applies to `/search`) | mem |
| `/delivery/quote` | 30/min per IP | mem |
| `POST /events` | 60/min per visitor id; 120/min per IP | mem (fails open; the event writer also drops on overload) |
| `POST /consent`, `POST /consent/erasure` | 20/hour per IP | pg |
| all other public GET (pages and API) | 300/min per IP | mem |

## 4. Staff permission catalog (code constants)
`catalog.read`, `catalog.write`, `catalog.publish`, `media.write`, `inventory.read`, `inventory.adjust`, `boxes.write`, `discovery.write`, `orders.read`, `orders.update`, `orders.cancel`, `payments.read`, `payments.refund`, `delivery.read`, `delivery.write`, `customers.read`, `customers.write`, `customers.export`, `promotions.read`, `promotions.write`, `content.write`, `settings.read`, `settings.write`, `analytics.read`, `analytics.export`, `staff.read`, `staff.manage`, `audit.read`.

Seeded roles (Q-10 defaults, editable): **Owner** (all permissions, resolved in code from the catalog; the role has no permission rows and cannot be edited — ADR-018); **Manager** (all except `staff.manage`, `settings.write`); **Catalog editor** (`catalog.*`, `media.write`, `boxes.write`, `discovery.write`, `inventory.*`, `content.write`); **Order operator** (`orders.*`, `payments.read`, `delivery.*`, `customers.read`, `inventory.read`); **Support** (`orders.read`, `payments.read`, `delivery.read`, `customers.read`).

## 5. Resource catalog

### 5.1 Storefront (public / cart)
| Method & path | Auth | Purpose | Story |
|---|---|---|---|
| GET `/categories` | public | category tree (published; hidden age-restricted categories omitted); `boxEligible=true` prunes to categories with box-eligible products (ADR-022) | S2.6, S4.4 |
| GET `/categories/{slug}` | public | category detail + effective facet config (own → nearest ancestor → default [brand, price]) + `ageRestricted`; hidden restricted → 404; slug in any locale, non-canonical → 301 data for the page (ADR-022 §1.3: published state and visibility checked before redirecting, a non-visible entity → 404 for every slug incl. other-locale and `slug_redirects`; `Location` relative, exactly one leading `/`, from route template + `LOCALES` prefix + re-validated DB canonical slug; query dropped or rebuilt from allowlisted params) | S2.6 |
| GET `/products` | public | listing (ADR-022 §2.4): `locale`, `category` (incl. descendants), `kind` (`standard` = sold-separately single gifts, `gift_box`), `boxEligible=true` (builder picker), `brand` (repeated slug, ≤ 20, more → 422), `priceMin`/`priceMax` (qəpik, `^\d{1,13}$`, ≤ cap, min ≤ max), `attr.<code>=` (code `^[a-z0-9_]{1,40}$`, effective facets only, unknown → 422; ≤ 10 keys × ≤ 20 values), `inStock`, `sort` (allowlist), `limit` (`^\d{1,3}$`, 1–100), `cursor` (≤ 512 base64url chars, HMAC over `v \| route scope \| payload` verified with `timingSafeEqual` before parsing, bound to sort + locale + filter hash); repeated single-valued param, > 64 params or query > 2 KB → 422 → `{ items, nextCursor, facets? (first page only; disjunctive counts under the base predicate — published, age visibility, `sold_separately`/`boxEligible`, demo policy — never dropped; brand ≤ 50 values + selected; price min/max), appliedFilters }` | S2.6, S2.9, S3.4, S4.4 |
| GET `/products/{slug}` | public | product / gift box detail incl. variants, availability, composition, brand, `ageRestricted`, `alternates`; hidden restricted items → 404 | S2.7, S4.2 |
| GET `/search` | public | `q` (1–100 chars), `locale`, the `/products` filters, cursor (filter hash also covers `q`, `kind`, `boxEligible`, `category`, brands, price, `attr.*`, `inStock`; not interchangeable with `/products` cursors) → items, facets (same shape as `/products`), `meta.engine`; `en` searches `en` + `az` documents (ADR-022 §1.6) | S3.1 |
| GET `/search/suggestions` | public | `q` → ≤ 8 suggestions | S3.2 |
| GET `/discovery` | public | active flow: steps + options | S3.6 |
| GET `/discovery/results` | public | selections → items (same shape as `/products`) | S3.6 |
| GET `/box-builder/packaging` | public | builder-visible packaging options | S4.3 |
| POST `/box-builder/validate` | public | packaging + items + message → validated config + price or `errors[]` | S4.3 |
| GET `/cart` | cart | cart with recomputed prices, issues, applied promotion | S5.1 |
| POST `/cart/lines` | cart | add variant or custom box line | S5.1, S4.4 |
| PATCH `/cart/lines/{lineId}` | cart | change quantity / gift message | S5.1 |
| DELETE `/cart/lines/{lineId}` | cart | remove line | S5.1 |
| PUT `/cart/coupon` · DELETE `/cart/coupon` | cart | apply/remove coupon | S8.2 |
| POST `/delivery/quote` | cart | address → available methods + prices | S5.2 |
| POST `/checkout/orders` | cart (+ `Idempotency-Key`) | place order; body includes `ageAttestation { confirmed, version }`, required when the cart has an age-restricted line (else 422 `age-attestation-required`); order records `locale` and the attestation (ADR-022); returns `orderNumber`, `paymentRedirectUrl`; guests also get `__Host-mg_oa` (7 d) | S5.3, S6.1 |
| POST `/orders/{orderNumber}/payments` | order-access (`checkout` origin) or owning customer (+ `Idempotency-Key`) | retry payment for a `pending_payment` order | S6.3 |
| GET `/orders/{orderNumber}/status` | order-access | payment/order status for the return page | S6.3 |
| GET `/orders/{orderNumber}` | order-access | guest order view (full for `checkout` tokens, masked for `lookup` tokens) | S6.3, S7.2 |
| POST `/orders/lookup` | public | guest lookup: `orderNumber` + `email` or phone (normalised; identical 404 for any mismatch) → sets `__Host-mg_oa` (1 h) and returns the masked view | S7.2 |
| GET `/pages/{slug}` · GET `/navigation` · GET `/home` | public | content | S9.1–S9.3 |
| POST `/events` | analytics-consent | behavioural events (ADR-021 §2): `{ events: [{ type, schemaVersion, occurredAt, route, props }] }`, ≤ 20 events, ≤ 16 KB; strict Zod schema per `type` (unknown types and keys → 422); sent with `fetch` `keepalive` and `application/json` (SEC-09 CSRF applies, no `text/plain`); `visitor_id`/`subject_id` only from cookie and session, never from the body; no consent in force → 204 and nothing written; accepted → 202 | ADR-021 |
| GET `/consent` · POST `/consent` | public / customer | current choice per purpose and notice version · record a choice `{ purpose, granted, noticeVersion }` (appends a `consent_record` row; `source` set by the server); `analytics` grant sets `__Host-mg_vid`, withdrawal clears it; both set `__Host-mg_consent` | ADR-021 |
| POST `/consent/erasure` | public / customer | "delete my data": erases analytics events of the current `__Host-mg_vid` and, when signed in, of every subject id of the customer; ids only from cookie and session; then clears `__Host-mg_vid`; 204 | ADR-021 |

### 5.2 Customer auth and account
| Method & path | Auth | Purpose | Story |
|---|---|---|---|
| POST `/auth/register` | public | register; generic response | S1.6 |
| POST `/auth/login` · POST `/auth/logout` | public / customer | session | S1.7 |
| POST `/auth/password-reset` · POST `/auth/password-reset/confirm` | public | reset flow (token from the link fragment, sent in the body) | S1.8 |
| POST `/auth/verify-email` · POST `/auth/verify-email/resend` | public / customer | verification. Verify answers `200 {state:'email-verified', alreadyVerified}`: a used or expired link of an already verified account is neutral (`alreadyVerified: true`), any other bad link is 422. Resend always answers 202 (verified account: no mail), limited per IP, email and account; mail links honour the stored locale (`/en` prefix for English) | S1.9 |
| GET/PATCH `/account` | customer | profile (incl. `preferredLocale` `az`\|`en`, ADR-022), marketing consent (email is not patchable here) | S7.1 |
| POST `/account/email-change` · POST `/auth/email-change/confirm` | customer (current password) / public (token) | start email change (token mailed to the new address, notice to the old); confirm applies it | S7.1 |
| POST `/account/password` | customer | change password | S7.1 |
| GET/POST `/account/addresses` · PATCH/DELETE `/account/addresses/{id}` | customer | addresses | S7.1 |
| GET `/account/orders` · GET `/account/orders/{orderNumber}` | customer | history and detail with timeline | S7.2 |
| POST `/account/deletion` | customer | anonymise account; also erases the customer's analytics events (ADR-021) | S7.3 |

### 5.3 Staff auth (all on `ADMIN_ORIGIN`)
| Method & path | Auth | Purpose | Story |
|---|---|---|---|
| POST `/admin/auth/login` | public | password step → `two-factor-required` (partial session, 5 min) | S1.1 |
| POST `/admin/auth/totp` · POST `/admin/auth/totp/enroll` · POST `/admin/auth/recovery` | partial staff session | 2FA steps (enrolment forced when TOTP is not set) | S1.1 |
| POST `/admin/auth/step-up` | staff | `{ totpCode \| recoveryCode }` → refreshes the step-up window (10 min); no token rotation | S1.1 |
| POST `/admin/auth/logout` · GET `/admin/auth/me` | staff | session, own permissions | S1.1, S1.5 |
| POST `/admin/auth/invite/accept` | public (token in body) | set password (12–128) + enrol 2FA | S1.3 |
| POST `/admin/auth/password-reset` · POST `/admin/auth/password-reset/confirm` | public | request (always 202) / confirm with `{ token, newPassword, totpCode \| recoveryCode }`; code required when TOTP is enrolled (ADR-018) | S1.1 |

Host CLIs (no HTTP surface, ADR-018): `npm run staff:bootstrap -- --email <e>` (only when no active Owner exists) and `npm run staff:recover -- --email <e>` (break-glass).

### 5.4 Admin (all `staff:<permission>`; every mutation audited)
| Resource | Endpoints | Permission (read / write) | Stories |
|---|---|---|---|
| Staff users | `/admin/staff` CRUD (list filters: `status`, `roleId`, `q` = name/email substring, case-insensitive, 1-100 chars), `/admin/staff/{id}/disable`, `/admin/staff/{id}/unlock`, `/admin/staff/{id}/reset-2fa`, `/admin/staff/{id}/sessions/revoke`, POST `/admin/staff/invitations` | `staff.read` / `staff.manage`; invite, disable, unlock, reset-2fa, role assignment **step-up** | S1.3 |
| Roles | `/admin/roles` CRUD, GET `/admin/permissions` | `staff.read` / `staff.manage`; create/edit **step-up**; Owner role read-only | S1.2 |
| Audit log | GET `/admin/audit-log` (filters `actorId`, `actorQ` = actor name/email substring, entity, action, date) | `audit.read` | S1.4 |
| Categories | `/admin/categories` CRUD, PUT `/admin/categories/order`; fields `ageRestricted` (set true: `catalog.write`; any write that makes an effectively restricted category not restricted — clearing the flag, reparenting out of a restricted subtree — `catalog.publish` + **step-up**, else 401 `two-factor-required`, audited with before/after effective restriction) and `restrictedSalesEnabled` (turning on: `catalog.publish` + **step-up**; turning off: `catalog.write`, fast stop) (ADR-022 §4) | `catalog.read` / `catalog.write` | S2.1, S2.10 |
| Brands | `/admin/brands` CRUD (delete blocked while referenced) (ADR-022) | `catalog.read` / `catalog.write` | S2.9 |
| Attributes | `/admin/attributes` CRUD, `/admin/attributes/{id}/options` CRUD + order | `catalog.read` / `catalog.write` | S2.2 |
| Products | `/admin/products` CRUD, `/admin/products/{id}/variants` CRUD, POST `/admin/products/{id}/publish|unpublish|archive`; removing/replacing a restricted category assignment (primary included) so the product is no longer age-restricted needs `catalog.publish` + **step-up** (else 401 `two-factor-required`), audited with before/after effective restriction (ADR-022 §4) | `catalog.read` / `catalog.write`, publish `catalog.publish` | S2.3 |
| Media | POST `/admin/media` (multipart), PATCH `/admin/media/{id}` (alt), DELETE | `media.write` | S2.4 |
| Inventory | GET `/admin/inventory` (low-stock filter), POST `/admin/inventory/{itemId}/adjustments`, GET `/admin/inventory/{itemId}/movements` | `inventory.read` / `inventory.adjust` | S2.5 |
| Packaging | `/admin/packaging` CRUD | `catalog.read` / `boxes.write` | S4.1 |
| Gift boxes | `/admin/gift-boxes` CRUD (composition); removing the last restricted component (box no longer age-restricted) needs `catalog.publish` + **step-up**, audited (ADR-022 §4) | `catalog.read` / `boxes.write` | S4.2 |
| Discovery | `/admin/discovery-flows` CRUD, `/admin/discovery-flows/{id}/steps` CRUD + order, `/admin/categories/{id}/facets` PUT | `catalog.read` / `discovery.write` | S3.4, S3.5 |
| Delivery | `/admin/delivery/zones`, `/admin/delivery/methods`, `/admin/delivery/rates`, `/admin/delivery/pickup-points` CRUD | `delivery.read` / `delivery.write` | S5.2 |
| Orders | GET `/admin/orders` (filters incl. `review=open`), GET `/admin/orders/{id}`, POST `/admin/orders/{id}/transitions`, POST `/admin/orders/{id}/notes`, POST `/admin/orders/{id}/cancel`, POST `/admin/orders/{id}/reinstate` (late payment, re-reserves stock, ADR-017), POST `/admin/orders/{id}/review/resolve` (`note` required) | `orders.read` / `orders.update`, cancel `orders.cancel` | S7.4, S6.5 |
| Delivery status | POST `/admin/orders/{id}/shipment/transitions` (`delivered` of a `requiresAgeCheck` order needs `ageCheckConfirmed: true`, ADR-022), PATCH `/admin/orders/{id}/shipment` (`{ trackingNote: string \| null }`, max 500, empty clears; audit holds lengths only) | `delivery.write` | S7.5, S5.6 |
| Payments | GET `/admin/orders/{id}/payments`, POST `/admin/payments/{id}/reconcile`, POST `/admin/payments/{id}/refunds` (**step-up**), POST `/admin/payments/{id}/resolve` (`failed_verification` exit, `{ to, reason }`, **step-up**, ADR-017) | `payments.read` / `payments.refund` | S6.5 |
| Customers | GET `/admin/customers` (`q` 2-100 chars, case-insensitive substring of name/email/phone; `status`; `limit`, signed `cursor`), GET `/admin/customers/{id}` (profile, status, `orderCount`, newest 50 order summaries; never credentials, sessions or tokens), POST `/admin/customers/{id}/disable` (body `{ reason? }`; ends all sessions, audited; repeat is a no-op 200; anonymised 409), POST `/admin/customers/{id}/analytics-erasure` (body `{ note }` 3-300; request received outside the site; audit entry only, 202; the note's length is audited, not its text), GET `/admin/customers/export` (**step-up**; `format=json\|csv`, default json; non-anonymised customers, capped at 50000 rows; audit holds row count and format only; CSV cells starting with `= + - @` are quoted-prefixed) | `customers.read` / `customers.write`, export `customers.export` | S7.6, ADR-021 |
| Promotions | `/admin/promotions` CRUD, `/admin/promotions/{id}/coupons` CRUD/bulk, GET `/admin/promotions/{id}/usage` | `promotions.read` / `promotions.write` | S8.1–S8.3 |
| Content | `/admin/pages` CRUD, `/admin/home-blocks` CRUD + order, `/admin/navigation` PUT | `content.write` (read: any staff) | S9.1–S9.3 |
| Settings | GET/PATCH `/admin/settings` (PATCH **step-up**; includes the global switch `catalog.age_restricted_sales_enabled`, ADR-022; payment provider/mode are env-only and read-only here) | `settings.read` / `settings.write` | FR-A16 |
| Analytics | GET `/admin/analytics/summary|sales|top-items|promotions|funnel|low-stock` (`from`, `to`, `granularity`), GET `/admin/analytics/export` | `analytics.read` / `analytics.export` | S10.1 |

### 5.5 Integrations and operations
| Method & path | Auth | Purpose |
|---|---|---|
| POST `/payments/webhooks/{provider}` | webhook signature | provider events (raw body preserved for signature) |
| GET `/api/health/live` · GET `/api/health/ready` | public (no details in body beyond status) | container/orchestrator checks |

### 5.6 Cart and delivery notes (MG-170, S5.1/S5.2)
Deviations from and refinements of the rows above:
- Cart responses carry no applied promotion yet; `/cart/coupon` arrives with S8.2. Every write returns the whole cart (`201` on add, `200` on change and delete). `locale` is a query parameter on all cart routes and on the quote.
- Line problems on read are `lines[].issues[] { code, available?, max?, variantId? }` with `hasIssues`; `subtotal` counts only lines without issues. A write that would produce an issue is `422 validation`; lowering a quantity or editing the message is always accepted.
- Admin delivery lists return all rows as `{ items, nextCursor: null }` (no `limit`/`cursor`).
- Pickup points have no version column, so they return no `ETag` and PATCH/DELETE need no `If-Match`.
- Creating a guest cart (first add without a live cart): 30/hour per IP, pg store (fails closed, 503); over limit `429 rate-limited` with `Retry-After`. Existing carts are not limited. The jobs runner deletes expired guest carts that no order references (MG-175).
- Quote: an inactive district zone offers nothing (no fallback to the city zone); a pickup method without an active point is omitted. `phone` and street fields are validated only, never stored.

### 5.7 Checkout and order notes (MG-171, S5.3-S5.6)
Deviations from and refinements of the rows above:
- `POST /checkout/orders` body: `contact {name,email,phone}`, `deliveryMethodId`, `pickupPointId?` (pickup only), `address` (the quote address; `streetLine` required for courier, not stored for pickup), `expectedTotalMinor` (compared only; mismatch → `cart-changed`), `termsAccepted: true`, `locale`, `ageAttestation?`. No payment method yet: cash on delivery is disabled, orders stay `pending_payment` / `initiated` until expiry, and `paymentRedirectUrl` is `null` until M6. Response `201 { orderNumber, total, paymentRedirectUrl }`.
- Only stock problems → `409 out-of-stock`; any other cart problem or a changed total → `409 cart-changed`. Both carry `cart` (except a shortfall found while reserving); a total mismatch also carries `total` and `deliveryPrice`. `age-attestation-required` carries the current `version`.
- Guest checkout off → `401 unauthenticated`. A fourth open `pending_payment` order of one cart or customer → `409 conflict`. The cart is kept after placement (M6 converts it on payment).
- An idempotent replay returns the stored body and, for guests, a fresh `__Host-mg_oa` cookie. The place-order limit counts every attempt, replays included.
- `GET /orders/{orderNumber}/status` → `{ orderNumber, status, paymentStatus, deliveryStatus, total }`; any unauthorised or unknown number → `404`.
- `POST /admin/orders/{id}/shipment/transitions` body `{ to, ageCheckConfirmed? }` → `{ orderId, status, deliveryStatus }`. The first step moves the order to `processing`, `delivered` to `completed`. A missing ID check → `422` at `/body/ageCheckConfirmed`.
- Buyer and guest order detail `delivery` also carries `status`, `trackingNote`, `preparingAt`, `outForDeliveryAt`, `readyAt`, `deliveredAt`. Admin order detail adds `allowedNext` (delivery steps valid now for the shipment type and order status).
- Reservation expiry runs every 60 s in the app process when `JOBS_ENABLED` is true (a timer; pg-boss of ADR-008 is not installed yet).
- Order emails (MG-203, S7.7; no HTTP surface): `recordStatusEvent` queues a row in `email_outbox` in the same transaction (order placed -> `order_received`; payment `paid`/`failed`/`refunded`/`partially_refunded` -> `payment_confirmed`/`payment_failed`/`order_refunded`; delivery `out_for_delivery`/`delivered` -> `order_shipped`/`order_delivered`; order `cancelled`/`expired` -> `order_cancelled`). `dedupe_key` is `<template>:<orderId>` (refunds add `:<status>`), so replays queue once. The 60 s job sends due rows (batch 20, `FOR UPDATE SKIP LOCKED`, 5 min lease), backs off 1m, 5m, 30m, 2h, 6h, and marks `failed` on the fifth failure. Mail is rendered at send time in the order locale (`az` fallback) with a neutral greeting; guests get the order-lookup link. Only a short code is stored in `last_error_code`; addresses, bodies and error messages are never logged.

## 6. Change policy
Additive changes are free; breaking changes need `/api/v2` for that resource group plus `Deprecation`/`Sunset` headers. CI runs a breaking-change diff of `openapi.json` against `main`.

### 5.8 Payment notes (MG-177, S6.1-S6.5)
Deviations from and refinements of the rows above and of `overview.md` §5-6:
- `POST /checkout/orders` returns `paymentRedirectUrl`, or `null` when the provider did not answer (the order stays payable by retry). `POST /orders/{orderNumber}/payments` body `{}` (+ `Idempotency-Key`) → `200 { paymentRedirectUrl }`; `409 conflict` for a non-`pending_payment` order or a `failed_verification` attempt; `503` when the provider did not answer. A replayed key never creates a second attempt.
- A `failed`/`cancelled` payment does **not** release the reservation (overview §5 says it does): the order stays `pending_payment` until its TTL so the buyer can retry. Retry does not extend the TTL.
- `ProviderEvent` adds `currency`, `paymentId?` and `refundRef?`; `verifyWebhook` receives `now`. A refund event without `refundRef` that matches no pending refund changes nothing (outcome `error`, alert). A `paid` event is never dropped as `stale`.
- Webhook: `200 {}`; bad signature or stale timestamp `401` with empty `detail`; a provider other than the configured one `404`.
- Sandbox (404 unless it is the configured provider): `GET /payments/sandbox/{paymentId}` → `{ orderNumber, status, amount }`; `POST` the same path `{ decision: approve|decline|cancel|timeout }` → `{ orderNumber }`. Both need order access with a `checkout` token or the owning customer (a `lookup` token gets `404`); a finished payment → `409`. Decisions run synchronously (no job queue exists).
- `POST /admin/payments/{id}/reconcile` body `{}` needs `payments.refund` (it changes state) → `{ paymentId, status, result }`. Refunds: `{ amountMinor, reason }` + `Idempotency-Key` → `201` refund; `pending` means the provider has not confirmed; repeating the same request with the same key asks it again.
- `POST /admin/payments/{id}/refunds/{refundId}/reask` body `{}` (`payments.refund` + step-up, MG-185) → `200` refund. Asks the provider about an existing pending refund under its stored key; never creates a refund. A settled refund is returned unchanged without a provider call; no answer leaves it `pending`; `404` if the refund is not of that payment; `409 conflict` if the configured provider cannot be asked. Audited as `payments.refund_reasked`. Resolve: `{ to, reason }` → `{ paymentId, status }`. `GET /admin/orders/{id}/payments` → `{ items }` with events (no payloads) and refunds.
- `GET /admin/payments` (`payments.read`, MG-183): query `limit`, `cursor`, `status`, `reviewFlagged=true|false` (open, unresolved order flag), `orderNumber` (exact) → `{ items, nextCursor }`, newest first. Item: `{ id, orderId, orderNumber, orderStatus, reviewReason (null unless open), provider, status, isTest, amount, refunded, initiatedAt, paidAt, completedAt }`; no customer PII. A cursor is valid only with the filters that issued it; bad query → `422`.
- Status queries confirm payments only, not refunds. The jobs are in-process timers (no pg-boss).
- A refund event that arrives before the capture is retried by the job; after 5 attempts it closes as `error` with an alert. A `refundRef` already applied is `duplicate_state`.

### 5.9 Account notes (MG-186, S7.1)
- All routes: `customer` auth; the account is always the session's. Writes reject unknown fields (`422`).
- `GET /account` and `PATCH /account` → `200 { email, emailVerified, fullName, phone, preferredLocale, marketingConsent }`. PATCH body (at least one): `fullName`, `phone` (E.164, `null` clears), `preferredLocale` `az`|`en`, `marketingConsent`. A changed consent appends a `consent_record` (source `account_settings`); the same value appends nothing.
- `POST /account/password` body `{ currentPassword, newPassword }` → `200 { state: "password-changed" }` with a new session cookie; all other sessions and unused reset tokens stop working; a notice mail is sent. Wrong current password → `422` `invalid_password` at `/body/currentPassword`; policy failure → `422` at `/body/newPassword`; over limit → `429`.
- `POST /account/email-change` body `{ newEmail, currentPassword, locale? }` → always `202 { state: "email-change-requested" }` for a right password, whether the address is free, taken or the current one (no existence leak; a taken address receives the "account exists" mail). A free address gets a 24 h single-use `email_change` token (link fragment `#t=`, page `/hesab/email-deyisimi`) and the old address a notice; a new request voids the earlier unused token. Wrong password → `422` `invalid_password` at `/body/currentPassword`; limits: per IP 10/min and per account 5 per 15 min (right or wrong) → `429`.
- `POST /auth/email-change/confirm` (`public`) body `{ token }` → `200 { state: "email-changed" }`. One transaction: token consumed, email replaced and marked verified, all sessions revoked (sign in again), other unused email-change and verification tokens voided, audit `account.email.changed` (no address); the old address is notified. Unknown, used, expired, wrong-purpose, taken-since or inactive-account tokens → `422` `invalid_token` at `/body/token`; per-IP limit shared with other confirm endpoints → `429`.
- Address: `{ id, label, recipientName, phone, city, district, streetLine, building, apartment, notes, isDefault }`; `label`, `district`, `building`, `apartment`, `notes` are nullable, and optional on create. `GET /account/addresses` → `{ items, nextCursor: null }` (default first, then oldest). `POST` → `201` address; an 11th → `409 conflict`. `PATCH` → `200` address; `DELETE` → `204`. Another customer's or an unknown id → `404`. `isDefault: true` moves the default; deleting the default promotes none. `POST` has no idempotency key: a retry can add a duplicate.

### 5.11 Account deletion notes (MG-190, S7.3)
- `POST /account/deletion` (`customer`, same-origin + CSRF like other account writes) body `{ currentPassword }` → `204` with the session cookie cleared. Wrong password → `422` `invalid_password` at `/body/currentPassword`, nothing changes; over limit (same budget as password change: per IP and per account) → `429`. A disabled, already anonymised or unknown account, a repeat call and a request that lost a race to a concurrent password change all answer `401` and change nothing.
- One transaction: customer becomes `anonymised` (placeholder `anonymised-<id>@anonymised.invalid`, name `Anonymised`, phone and password hash null, marketing consent off with a withdrawal ledger row if it was on); saved addresses deleted; all sessions revoked; unused auth tokens deleted (an `email_change` row would otherwise keep `target_email`); the customer's orders are kept (totals, lines, payments, status history) but `contact_*`, `notes_customer`, the address snapshot and `order_lines.gift_message` are nulled and `anonymised_at` set; lookup tokens of those orders are revoked; one audit row `account.deletion.completed` (no personal data). A failed attempt writes `account.deletion.failed`.
- Guest orders placed with the same email but no `customerId` are not linked to the account: they keep their contact data and stay reachable through `POST /orders/lookup`. Free-text `order_status_events.reason` stays too: the table is append-only (trigger and grants), so clearing it needs a DBA migration.
- The confirmation mail goes to the pre-anonymisation address after the commit. The old email then behaves as an unknown account at login.
- Open seam: `customers.analytics_subject_id` and `analytics.erase_subject` (ADR-021) do not exist yet; the deletion code carries a marked seam and erases no analytics events until they do.

### 5.10 Order history and guest lookup notes (MG-188, S7.2)
- `GET /account/orders` (`customer`): `limit`, `cursor` → `{ items, nextCursor }`, newest first. Item: `{ orderNumber, status, paymentStatus, deliveryStatus, total, placedAt }`. A cursor is valid only for the customer it was issued to; bad query → `422`.
- `GET /account/orders/{orderNumber}` (`customer`) and `GET /orders/{orderNumber}` (`order-access`) → item fields plus `{ masked, totals: { subtotal, discount, delivery, tax, total }, lines: [{ type, name, sku, unitPrice, quantity, lineTotal, giftMessage, children: [{ name, sku, quantity }] }], delivery: { type, method, pickupPoint } | null, contact: { name, email, phone }, address | null, timeline: [{ kind, status, at }] }`. Not the owner, no valid token or unknown number → `404`. No actor, staff reason, note or review field is returned.
- Masked (`lookup` token): name and recipient name partly hidden; contact and address `phone` and `email` are `null`; only `city` of the address; `giftMessage` is `null`. Owner session and `checkout` token get everything.
- `POST /orders/lookup` body `{ orderNumber, email | phone }` (exactly one; phone in E.164, separators ignored) → `200` masked view + 1 h cookie. It replaces any `__Host-mg_oa` cookie the browser holds. Both rate limits count every attempt, so guessing can block a number's lookup for the rest of the hour.

### 5.11 Admin orders notes (MG-192, S7.4)
- `GET /admin/orders` (`orders.read`): `limit`, `cursor`, `status`, `payment`, `delivery`, `from`/`to` (UTC dates, inclusive), `orderNumber` (prefix), `customer` (contact name, email or phone contains), `review=open` -> `{ items, nextCursor }` newest first; item `{ id, orderNumber, status, paymentStatus, deliveryStatus, total, placedAt, customerName, reviewOpen }`. A cursor is valid only with the filters it was issued for; bad query or cursor -> `422`.
- `GET /admin/orders/{id}` (`orders.read`): the unmasked order view plus `{ id, version, cancelReason, review, payments[], timeline[] }`. Timeline rows carry `from`, `actorType`, `actorId`, `reason` and `customerVisible` (hidden events included). Unknown id -> `404`.
- `POST /admin/orders/{id}/transitions` (`orders.update`) `{ to, reason? }`: only `processing` and `completed`, each checked by the state machine (`confirmed -> processing -> completed`); any other target or source -> `409 invalid-state-transition`. Delivery steps still move the order themselves.
- `POST /admin/orders/{id}/cancel` (`orders.cancel`) `{ reason }` (3-300 chars): one transaction under the row lock. Active reservations are released (`release` movement), sold stock of a confirmed/processing order is returned (`return` movement), initiated/pending payment attempts become `cancelled`. A repeat on a cancelled order is `200` and changes nothing. A completed or expired order -> `409`. A paid order is not refunded here; refunds stay `payments.refund` with step-up.
- `GET /admin/orders/{id}` also returns `notes[]`: `{ id, body, authorId, authorName, createdAt }`, newest first. Notes are internal; no customer or guest endpoint returns them.
- `GET /admin/orders/{id}` also returns `requiresAgeCheck: boolean` (from `orders.requires_age_check`, ADR-022).
- `POST /admin/orders/{id}/notes` (`orders.update`) `{ body }` (1-2000 chars, trimmed) -> `201 { id }`. Append-only. Unknown id -> `404`; bad body -> `422`.
- `POST /admin/orders/{id}/reinstate` (`orders.update`) `{ reason? }` (3-300 chars): late-payment reinstatement (ADR-017), one transaction under the row lock. Allowed only for a `cancelled` or `expired` order with an open `late_payment` review and `paymentStatus=paid`; any other state -> `409 invalid-state-transition`. Every held line is reserved again and sold (`reservation` + `sale` movements); if any item lacks available stock -> `409 conflict` and nothing changes. The order becomes `confirmed` (status event with the staff actor) and the review is closed. A repeat on an already reinstated order is `200` and changes nothing. No step-up (no money moves).
- `POST /admin/orders/{id}/review/resolve` (`orders.update`) `{ note }` (required, 1-2000 chars): closes the open review flag and stores `note` as an order note. No open flag -> `409 conflict`.
- Audit rows: `order.transition`, `order.cancel` (before/after status, reason), `order.reinstate` (before/after status, reason), `order.note` and `order.review_resolve` (ids only; the note text is never audited). Status events carry the staff actor and reason.
