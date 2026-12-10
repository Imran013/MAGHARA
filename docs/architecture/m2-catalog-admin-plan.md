# M2 Catalog Admin API — Implementation Plan

- Status: Proposed (MG-093, 2026-12-10), software-architect. Scope: backlog S2.1-S2.5, S2.9 and the admin parts of S2.10.
- Inputs (settled, not reopened): `api-contracts.md` §1, §4, §5.4; `database/schema.md` §4-§6 (MG-084, MG-092 implementation notes); ADR-009, ADR-016, ADR-020, ADR-022.
- No new problem types, no new permissions, no new HTTP conventions. Every additive contract detail below is marked **(additive)**.

## 1. Cross-cutting rules for every endpoint

| Topic | Rule |
|---|---|
| Auth | `defineRoute({ auth: 'staff', permission })` on every handler; the SEC-43 test (`tests/integration/staff/admin-route-declarations.test.ts`) scans `src/app/api/v1/admin/**` automatically, so new routes get the 401/403 matrix with no test edit. |
| Static step-up | `stepUp: true` in `defineRoute` only where the endpoint always needs it (none in M2). |
| Conditional step-up | Value-dependent rules (age restriction, `restrictedSalesEnabled` on) are checked **inside the write transaction, after the change is applied and before commit**: compute effective restriction before/after, and if a rule fires call `requirePublishStepUp(ctx)` (new helper in `admin-api/common.ts`: `catalog.publish` missing → 403 `forbidden`; TOTP older than `STEP_UP_WINDOW_MS` → 401 `two-factor-required`). The throw rolls the change back. Same order as `authenticateStaff` (permission, then step-up). |
| Concurrency | GET one → `ETag: "<version>"` (`etag()`); PATCH/DELETE and lifecycle POSTs read `ifMatchVersion()` (missing → 422 `/headers/if-match` `required`); service does `SELECT … FOR UPDATE`, compares `version`, else 412 `version-mismatch` (roles pattern). Writes that touch only side tables (translations, links, values) also **touch the parent row** so `bump_version()` fires (roles pattern, `staff/roles.ts`). Responses of writes return the new `ETag`. |
| Audit | `writeAudit(tx, …)` in the same transaction (SEC-49); `permission` = the permission actually used (`catalog.publish` when a conditional rule fired); `before`/`after` via `pickAllowed` snapshots; never include `search_*` columns; translations as `{ az, en }`. Action codes `<entity>.<verb>` listed per endpoint. |
| Errors | DB constraint names map to domain errors with `pgViolation()` / `isUniqueViolation()` (never a generic 23505 catch): unique → 409 `conflict` + `errors[{pointer, code}]` (`slug-taken`, `name-taken`, `code-taken`, `sku-taken`); FK RESTRICT on delete (23503) → 409 `conflict` code `in-use`; tree trigger (cycle/depth) → 422 `validation` code `invalid-parent`; deferred guards at COMMIT → see products. |
| Text | Translatable fields `{ az: {...}, en: {...} \| null }` (`en: null` deletes the `en` row). Free text through `sanitizeText`; `search_name` = `normalizeAz`/`normalizeEn(name)`. |
| Slugs | Optional on create (server `slugifyAz(name)`), validated by `zSlug`. A change writes the `slug_redirects` row in the same transaction; `en: null` keeps the `en` slug claimed via a redirect to the `az` canonical (schema §5.2). Collisions surface as `slug_registry_entity_type_slug_uq` → `slug-taken`. |
| Lists | `?limit=&cursor=` (default 24, admin max 200), HMAC cursor via `signCursor`/`verifyCursor` with a per-route scope bound to sort + filters; `{ items, nextCursor }`. Small sets (category tree, brands, attributes) return all rows with `nextCursor: null` (roles pattern). Admin alphabetical order via the `az-x-icu` helper. |
| Caching | All admin responses `private, no-store` (existing default for session routes). |

## 2. Shared server patterns to reuse (do not invent new ones)

- `defineRoute`, `json`, `RouteDeps` test seam (`src/server/http`); route files are 5-line re-exports of a factory (`src/app/api/v1/admin/roles/[id]/route.ts`).
- Route factories in `src/server/admin-api/<area>-routes.ts` (`createAdminStaffRoutes` shape: options with `deps`, `cursorKey`; thin handlers: parse → call module → map result).
- `requestMeta`, `staffOf`, `ifMatchVersion`, `etag`, `idempotencyKey` (`admin-api/common.ts`); `runIdempotent` (`src/server/idempotency`).
- Service shape from `staff/roles.ts`: `db.transaction`, row lock, version compare, mutation, `writeAudit` in `tx`, DTO built explicitly (`toDto`/pick, never raw rows).
- Contracts: `z.strictObject` bodies, `idParams`, `cursor` from `src/contracts/staff-admin.ts` style; JSON Merge Patch (absent = unchanged, `null` = clear).
- Tests: PGlite integration via `tests/helpers/staff.ts` (`createStaffEnv`, `fullLogin`, `adminRequest`); real-PG concurrency as `*.pg.test.ts`.
- New only: `requirePublishStepUp(ctx)` (above) and catalog-local helpers in `src/server/catalog/shared/` (translation upsert, slug change + redirect, constraint → domain error map). Both are thin and reused by every catalog slice.

## 3. Endpoints

Legend: **P** permission, **C** concurrency, **A** audit action, **SU** step-up.

### 3.1 Categories (S2.1, S2.10) — module `src/server/catalog`
| Endpoint | P | C | A | SU / notes |
|---|---|---|---|---|
| GET `/admin/categories` | `catalog.read` | none (list) | none | full tree, each node: version, status, flags, effective `isRestricted`/`salesEnabled`, product count |
| POST `/admin/categories` | `catalog.write` | n/a, 201 + ETag + Location | `category.create` | `ageRestricted: true` allowed with write; `restrictedSalesEnabled: true` → publish + SU; status ≠ `draft` → `catalog.publish` |
| GET `/admin/categories/{id}` | `catalog.read` | ETag | none | translations az/en, flags, effective restriction |
| PATCH `/admin/categories/{id}` | `catalog.write` | If-Match | `category.update`; flag/parent changes add `metadata.effectiveBefore/After` | SU + publish when any category in the old or new subtree loses effective restriction (clear flag, reparent out) or `restrictedSalesEnabled` turns on; turning it off = write only (fast stop); clearing `ageRestricted` also clears `restrictedSalesEnabled` in the same UPDATE (CHECK); status change → `catalog.publish` (no SU) |
| DELETE `/admin/categories/{id}` | `catalog.write` | If-Match | `category.delete` | children or product links → 409 `in-use` (RESTRICT) |
| PUT `/admin/categories/order` | `catalog.write` | body `{ parentId, items: [{ id, version }] }` must list exactly the current siblings; any version mismatch → 412 | `category.reorder` (one row, ids in order) | positions only; reparent goes through PATCH |

### 3.2 Brands (S2.9) — `src/server/catalog`
| Endpoint | P | C | A | Notes |
|---|---|---|---|---|
| GET `/admin/brands` (`q`, all rows) · GET `/{id}` | `catalog.read` | ETag on one | none | includes `productCount` |
| POST `/admin/brands` | `catalog.write` | 201 + ETag | `brand.create` | `name` 1-80 (case-insensitive unique → `name-taken`), slug unique → `slug-taken` |
| PATCH `/admin/brands/{id}` | `catalog.write` | If-Match | `brand.update` | slug change: no redirect (brand slugs are only facet values) |
| DELETE `/admin/brands/{id}` | `catalog.write` | If-Match | `brand.delete` | referenced → 409 `in-use` |

### 3.3 Attributes and options (S2.2) — `src/server/catalog`
| Endpoint | P | C | A | Notes |
|---|---|---|---|---|
| GET `/admin/attributes` · GET `/{id}` (with options) | `catalog.read` | ETag on one | none | |
| POST `/admin/attributes` | `catalog.write` | 201 + ETag | `attribute.create` | type rules mirror the CHECKs (unit only for `number`, axis only `single_select`, no filter/discovery on `text`) → 422 before the DB |
| PATCH `/admin/attributes/{id}` | `catalog.write` | If-Match | `attribute.update` | `type`/`isVariantAxis` change with values → trigger → 409 `in-use` |
| DELETE `/admin/attributes/{id}` | `catalog.write` | If-Match | `attribute.delete` | in use → 409 `in-use` |
| POST `/admin/attributes/{id}/options` | `catalog.write` | If-Match on the **attribute** (options have no version; the attribute is touched) | `attribute_option.create` | 422 for non-select types |
| PATCH · DELETE `/admin/attributes/{id}/options/{optionId}` | `catalog.write` | If-Match on the attribute | `attribute_option.update` / `.delete` | delete in use → 409 `in-use` |
| PUT `/admin/attributes/{id}/options/order` | `catalog.write` | If-Match on the attribute; body lists every option id once | `attribute_option.reorder` | |

### 3.4 Media (S2.4) — module `src/server/media`
| Endpoint | P | C | A | Notes |
|---|---|---|---|---|
| POST `/admin/media` (multipart: `file`, `altAz`, `altEn?`) | `media.write` | n/a, 201 | `media.upload` (metadata: bytes, mime, width, height, sha256 hex) | `allowMultipart: true`; body read with `readBodyBytes(request, 10 MB + 64 KB)` (bounded, never unbounded `formData()`), magic bytes JPEG/PNG/WebP, `limitInputPixels` 40 MP, width ≥ 320, auto-rotate, strip metadata, variants per schema §4 (closed width set, one JPEG fallback); files written to temp then renamed under `MEDIA_ROOT`, DB rows in one transaction, files removed if the transaction fails; never stores the original |
| GET `/admin/media/{id}` **(additive)** | `catalog.read` | none (no version column) | none | asset + variants + alt, needed by the product editor |
| PATCH `/admin/media/{id}` (`alt { az, en \| null }`) | `media.write` | no version column: last-write-wins (see D3) | `media.update` | az alt 1-300 required |
| DELETE `/admin/media/{id}` | `media.write` | none (D3) | `media.delete` | referenced → 409 `in-use`; files deleted after commit, best effort (orphan sweep job later, ADR-009) |

### 3.5 Inventory (S2.5) — module `src/server/inventory`
| Endpoint | P | C | A | Notes |
|---|---|---|---|---|
| GET `/admin/inventory` (`lowStock=true`, `q` = SKU/name, cursor) | `inventory.read` | none (list) | none | low stock = `available <= COALESCE(item.low_stock_threshold, setting inventory.low_stock_default)` |
| POST `/admin/inventory/{itemId}/adjustments` `{ delta, reason }` | `inventory.adjust` | **`Idempotency-Key` required (additive, D4)**; conditional UPDATE `on_hand + :d >= reserved` (schema §6) → else 409 `conflict` code `below-reserved` | `inventory.adjust` (before/after on_hand, reserved, reason) + `adjustment` movement, same tx | delta ≠ 0, \|delta\| ≤ 100 000, reason 3-300 |
| GET `/admin/inventory/{itemId}/movements` | `inventory.read` | none | none | cursor over `(at, id)` desc |

`inventory_items` rows are created **eagerly** by the products slice when a standard variant is created (`on_hand = 0`, no movement needed: ledger sums stay 0), through `createInventoryItem(tx, variantId)` exported by `@/server/inventory`.

### 3.6 Products and variants (S2.3, S2.10) — `src/server/catalog`
| Endpoint | P | C | A | SU / notes |
|---|---|---|---|---|
| GET `/admin/products` (`status`, `kind`, `categoryId`, `brandId`, `q`, `missingEn=true`, `sort` = `-updatedAt` default, `name`; cursor) | `catalog.read` | none | none | `missingEn` = no `en` translation row (S2.3 filter) |
| POST `/admin/products` | `catalog.write` | 201 + ETag | `product.create` | always `draft`; translations, `kind`, `brandId`, `categoryIds` + `primaryCategoryId`, `boxEligible`, `soldSeparately`, `featured`; `gift_box` creation is M4 (422 in M2, D6) |
| GET `/admin/products/{id}` | `catalog.read` | ETag | none | aggregate: translations, categories, media (ordered), attribute values, variants (each with its own version + inventory summary), effective restriction |
| PATCH `/admin/products/{id}` | `catalog.write` | If-Match (product version covers translations, categories, media order, attribute values: replace-set semantics per key) | `product.update` (+ effective restriction before/after when categories change) | SU + `catalog.publish` when the product goes from effectively restricted to not restricted; editing the `az` slug or removing the `az` row of a published product is blocked (422) |
| DELETE `/admin/products/{id}` | `catalog.write` | If-Match | `product.delete` | `draft` only (else 409 `invalid-state-transition`); inventory history → 409 `in-use` (use archive) |
| POST `/admin/products/{id}/publish` | `catalog.publish` | If-Match | `product.publish` | service pre-checks the publish requirements and returns 422 `validation` with one `errors[]` entry per missing item (az name/slug, primary category, ≥ 1 active variant, ≥ 1 image with az alt); the deferred `products_publishable_ck` failure at COMMIT is the backstop → 409 `invalid-state-transition` |
| POST `/admin/products/{id}/unpublish` · `/archive` | `catalog.publish` | If-Match | `product.unpublish` / `product.archive` | unpublish: `published|archived → draft`; archive: any → `archived` |
| POST `/admin/products/{id}/variants` | `catalog.write` | If-Match on the **product** (variant set change bumps it) | `variant.create` | SKU unique → `sku-taken`; price/compare-at checks; creates the inventory item for standard products; variant-axis values in the body |
| PATCH · DELETE `/admin/products/{id}/variants/{variantId}` | `catalog.write` | If-Match on the **variant** | `variant.update` / `variant.delete` | delete: last variant of a published product → 409 (trigger); stocked/with history → 409 `in-use` (deactivate instead); deactivating the last active variant of a published product → 409 (service rule, schema MG-092 note 5) |

Search document: product and category writes set `search_name` only, through `buildSearchDocument()` in a new minimal `src/server/search/document.ts` (repo-structure rule 6: only `search/` writes search columns). M3 extends it and runs `search:reindex`.

## 4. Implementation slices (backend-engineer; strictly sequential)

All slices run one after another (same agent type, CLAUDE.md). Owned paths are disjoint **except the two barrel files** `src/server/admin-api/index.ts` and `src/server/catalog/index.ts`, which receive export lines only and pass from slice to slice through `depends_on` (never two open slices at once). Each slice: contract first (`src/contracts/*`), then module, then routes, then tests; `npm run typecheck && npm run lint && npm test` green; `test:pg` for `*.pg.test.ts`.

| # | Slice | Owned paths | Depends | Risk / verifier |
|---|---|---|---|---|
| 1 | **Catalog foundation, categories, brands** (S2.1, S2.9, S2.10 category part) | `src/contracts/catalog-admin-common.ts`, `src/contracts/catalog-taxonomy.ts`, `src/server/catalog/{index.ts,shared/**,categories.ts,brands.ts}`, `src/server/search/**`, `src/server/admin-api/{common.ts,catalog-taxonomy-routes.ts,index.ts}`, `src/app/api/v1/admin/{categories,brands}/**`, `tests/integration/catalog-taxonomy/**` | MG-084 | elevated (conditional step-up): code-reviewer + security-engineer on the step-up hunks only |
| 2 | **Attributes and options** (S2.2) | `src/contracts/catalog-attributes.ts`, `src/server/catalog/attributes.ts`, `src/server/admin-api/catalog-attribute-routes.ts`, `src/app/api/v1/admin/attributes/**`, `tests/integration/catalog-attributes/**` (+ barrels) | 1 | standard: code-reviewer |
| 3 | **Media upload** (S2.4) | `src/contracts/media-admin.ts`, `src/server/media/**`, `src/server/admin-api/media-routes.ts`, `src/app/api/v1/admin/media/**`, `src/server/config.ts` (`MEDIA_ROOT`), `package.json`, `package-lock.json` (sharp 0.35.6 exact), `tests/integration/media/**`, test fixtures under `tests/integration/media/fixtures/` (+ admin-api barrel) | 1 | high (new dependency, untrusted file input): security-engineer + code-reviewer; devops follow-up for the volume/Caddy if not present |
| 4 | **Inventory** (S2.5) | `src/contracts/inventory-admin.ts`, `src/server/inventory/**`, `src/server/admin-api/inventory-routes.ts`, `src/app/api/v1/admin/inventory/**`, `tests/integration/inventory/**` (+ admin-api barrel) | 1 | standard (ledger): code-reviewer |
| 5 | **Products and variants** (S2.3, S2.10 product part) | `src/contracts/catalog-products.ts`, `src/server/catalog/{products.ts,variants.ts,product-values.ts}`, `src/server/admin-api/catalog-product-routes.ts`, `src/app/api/v1/admin/products/**`, `tests/integration/catalog-products/**` (+ barrels) | 1, 2, 3, 4 | elevated (publish + conditional step-up): code-reviewer + security-engineer on the step-up hunks only |

Order: 1 → 2 → 3 → 4 → 5 (inventory before products so `createInventoryItem` exists; inventory tests seed variants with SQL fixtures). Slice 3 may run before 2 if the Team Lead wants the security review earlier.

### Test expectations (minimum per slice)
- **Every slice:** SEC-43 matrix passes for new routes (automatic); unknown body keys → 422; missing `If-Match` → 422, stale → 412 and nothing written; each mutation writes exactly one audit row with the listed action, and none when the transaction fails (`audit-rollback` pattern); every mapped constraint returns its documented code (409/422), never 500.
- **1:** slug collision across locales and against a retired slug → `slug-taken`; slug change writes a redirect, A→B→A leaves none; `en: null` keeps the slug claimed; cycle/depth → 422 `invalid-parent`; delete with child or product → 409 `in-use`; reorder with a missing sibling or stale version → 422/412. Step-up matrix: clear `ageRestricted` (write only → 403; publish without fresh TOTP → 401; publish + fresh TOTP → 200 with before/after in audit); reparent a child out of a restricted parent (same three cases); `restrictedSalesEnabled` on (same); off with `catalog.write` only → 200; set `ageRestricted: true` with write only → 200. Brand: case-insensitive name dup, delete referenced → 409.
- **2:** each type rule (unit on non-number, axis on multi-select, filterable text) → 422; options on a non-select type → 422; type change with values → 409; delete in use (attribute and option) → 409; option reorder must list every id.
- **3:** JPEG/PNG/WebP accepted; renamed GIF/SVG/HTML/polyglot rejected by magic bytes; > 10 MB → 413; > 40 MP and < 320 px → 422; EXIF (GPS) absent from every variant; variant widths per the closed set for sources 319/320/1200/1440/1600/3000 px; exactly one JPEG; storage keys match the schema regex; failed DB insert leaves no files; delete in use → 409; CSRF still enforced for multipart (Origin).
- **4:** adjustment below reserved → 409 and no movement; replay with the same `Idempotency-Key` returns the first response, different body → 422 `idempotency-key-reused`; ledger sums equal item columns after a series; low-stock filter honours item threshold over the setting; `*.pg.test.ts`: 20 parallel adjustments keep `on_hand = SUM(delta_on_hand)`.
- **5:** publish missing each requirement → 422 listing it; publish OK; unpublish/archive transitions; delete non-draft → 409; SKU dup → `sku-taken`; variant create makes an inventory item (standard only); last variant/image of a published product cannot be removed (409); product with only a restricted secondary category: removing it needs publish + SU (three cases as in slice 1); `missingEn` filter; attribute value type mismatch and axis-on-product → 422; concurrent PATCH (`*.pg.test.ts`) → one 200, one 412.

## 5. Open decisions (recommended default first; the Team Lead may accept them all)

| # | Question | Recommended default |
|---|---|---|
| D1 | Category `status` change: `catalog.write` or `catalog.publish`? | `catalog.publish` (matches the permission's description "publish and unpublish catalog entities"); no step-up. |
| D2 | Global kill switch `catalog.age_restricted_sales_enabled` (S2.10) needs `PATCH /admin/settings`, which belongs to the settings feature (FR-A16). | Not in M2. The switch stays seeded `false` (fail closed) and Q-31 keeps sales off anyway; S2.10's switch AC moves to the settings task. |
| D3 | `media_assets` has no `version` column: concurrency for alt edits/delete. | Last-write-wins for alt PATCH, delete protected by RESTRICT FKs; no `If-Match`. Ask the DBA to add `version` only if two editors become real. |
| D4 | Inventory adjustment double-submit protection. | Require `Idempotency-Key` (existing `runIdempotent`, 24 h) — additive change to api-contracts §1 idempotency list; no `If-Match` (deltas commute, the DB guard prevents going below reserved). |
| D5 | Media processing sync or background job? pg-boss is not installed yet. | Synchronous in the request (≤ 10 MB, 40 MP), `sharp.concurrency(1)` and a process-wide semaphore of 2 concurrent uploads (excess → 429 `rate-limited` with `Retry-After`); plus a `mem` rate limit of 20 uploads/min per staff. Revisit with jobs in M3. |
| D6 | `gift_box` products via `/admin/products` in M2? | No: 422 for `kind: 'gift_box'` until M4 (`/admin/gift-boxes`); list/detail already show the kind. |
| D7 | Media library list `GET /admin/media`. | Not in M2; the product editor uploads and links. Add later as an additive endpoint if the UI needs reuse across products. |
| D8 | Per-item `low_stock_threshold` editing (column exists, no endpoint in the contract). | Defer; the global setting applies. Additive `PATCH /admin/inventory/{itemId}` later if asked. |
| D9 | Slug release (delete a registry row instead of keeping a redirect). | Not exposed in M2; slugs stay claimed via redirects (safe default). |
| D10 | Dev-mode serving of `/media/*` (ADR-009 "dev-only route handler") — owned by frontend paths. | Separate small task after slice 3 (frontend or backend by Team Lead choice); production serving stays Caddy (devops). |

## 6. Follow-ups outside these slices
- `api-contracts.md` §5.4 edits for the **(additive)** items (D4 idempotency, GET `/admin/media/{id}`, conflict codes) — software-architect, after the Team Lead accepts the defaults.
- Admin UI for M2 (frontend), storefront S2.6-S2.8 (backend + frontend), DBA plan review for the brand facet (S2.9 p95 ≤ 300 ms) — separate tasks.
