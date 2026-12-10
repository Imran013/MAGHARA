# MAĞARA — Index Plan

Every index names the query it serves (database-engineering-practices §3). PK and `UNIQUE` constraints that already create an index are listed only when they serve a named query. Foreign-key columns not covered by another index get one (listed in §9). "Evidence" rule: indexes marked **[verify]** are created from this design and confirmed with `EXPLAIN (ANALYZE, BUFFERS)` on the demo seed scaled to ≥ 5 000 products / 50 000 orders before release; unused indexes found via `pg_stat_user_indexes` are dropped. All `CREATE INDEX` on non-empty production tables use `CONCURRENTLY` in their own migration file (migrations.md §3).

Query IDs (`Q-…`) are used by the repository modules in test names and comments.

## 1. Storefront listing and filters (M2/M3)

| Q-ID | Query | Index |
|---|---|---|
| Q-LIST-1 | Listing by category (with descendants), newest first, keyset `(published_at DESC, id DESC)` | `products_published_idx ON products (published_at DESC, id DESC) WHERE status = 'published'` ; `product_categories_category_idx ON product_categories (category_id, product_id)` (reverse of PK) |
| Q-LIST-2 | Same, sorted by price asc/desc, keyset `(price_from_minor, id)`; **ADR-022:** with `kind` (the listing always passes it) and price range `priceMin/priceMax` | `products_kind_price_idx ON products (kind, price_from_minor, id) WHERE status = 'published'` (equality on `kind`, then range/sort/keyset; note: the plan check decides whether to append `AND sold_separately` to the predicate, or drop the older index below); kind-less sort keeps `products_price_from_idx ON products (price_from_minor, id) WHERE status = 'published'` (desc scans backward; drop candidate after the plan check) |
| Q-LIST-3 | Filter `kind=gift_box` | `products_kind_published_idx ON products (kind, published_at DESC, id DESC) WHERE status = 'published'` |
| Q-LIST-4 | Attribute filter `attr.<code>=<option>` (and facet counts) | `pav_attr_option_idx ON product_attribute_values (attribute_id, option_id, product_id)`; numeric range: `pav_attr_number_idx ON product_attribute_values (attribute_id, value_number, product_id) WHERE value_number IS NOT NULL`; boolean: `pav_attr_bool_idx (attribute_id, value_boolean, product_id) WHERE value_boolean IS NOT NULL` |
| Q-LIST-5 | PDP load by slug | `product_translations (locale, slug)` UNIQUE; variants by product `product_variants_product_idx (product_id, position)`; media `product_media` PK + `(product_id, position)` |
| Q-LIST-6 | In-stock filter / availability per variant | `inventory_items (variant_id)` UNIQUE; `inventory_items_available_idx ON inventory_items (variant_id) WHERE available > 0` |
| Q-LIST-7 | Category tree + facet config | `categories_parent_idx ON categories (parent_id, position) `; `category_translations (locale, slug)` UNIQUE; `category_facets (category_id, position)` |
| Q-LIST-8 | Slug redirect lookup on 404 | `slug_redirects (entity_type, locale, old_slug)` UNIQUE |
| Q-LIST-9 | Gift box availability (components of a box) | `gift_box_components (product_id)` (UNIQUE `(product_id, variant_id)` covers it); reverse `gift_box_components_variant_idx (variant_id)` (which boxes contain a variant) |
| Q-LIST-10 | Box builder eligible items | `products_box_eligible_idx ON products (published_at DESC, id DESC) WHERE status='published' AND box_eligible` |
| Q-LIST-11 | Brand filter and brand facet (`brand_id = ANY($n)` after slug→id lookup); RESTRICT check on brand delete (ADR-022 §2.2/§2.5) | `brands (slug)` UNIQUE; `products_brand_idx ON products (brand_id) WHERE brand_id IS NOT NULL` |
| Q-LIST-12 | Cross-locale slug resolution: slug → entity of a type, then canonical slug per locale (ADR-022 §1.3) | `slug_registry (entity_type, slug)` PK; `slug_registry (entity_id)`; per-locale canonical via PK `(<entity>_id, locale)` of the translation table; `slug_redirects (entity_type, locale, old_slug)` UNIQUE |
| Q-LIST-13 | Listing + disjunctive facet counts + age visibility (ADR-022 §2.4/§4) | counts are `GROUP BY` over the filtered set using Q-LIST-1/2/4/11 and `product_categories_category_idx`; visibility via `product_age_effective_v` (categories are small, CTE computed once) |
| Q-DISC-1 | Active discovery flow with steps/options | `discovery_flows_one_active_uq` (unique partial); `discovery_steps (flow_id, position)`; `discovery_step_options (step_id, position)` |

## 2. Search (M3, ADR-007)

| Q-ID | Query | Index |
|---|---|---|
| Q-SRCH-6 | `en` site search (ADR-022 §1.6): `locale IN ('en','az')`, `DISTINCT ON (product_id)`, `en` boost | the same two GIN indexes (they cover all locales); PK `(product_id, locale)` for the row pick; no locale-prefixed index. **[verify]** plan on a 5 000-product, 2-locale seed: p95 ≤ 300 ms (NFR-04); if the `en ∪ az` scan dominates, split into two index scans (`locale = 'en'` / `locale = 'az'`) and merge in the service |
| Q-SRCH-1 | Full-text over normalised text, ranked by `ts_rank_cd` | `product_translations_search_vector_idx ON product_translations USING gin (search_vector)` |
| Q-SRCH-2 | Typo tolerance / fallback: `similarity(search_name, :q) > t`, `search_name % :q` | `product_translations_search_name_trgm_idx ON product_translations USING gin (search_name gin_trgm_ops)` |
| Q-SRCH-3 | Suggestions: prefix on last token | same trigram index (`search_name LIKE :prefix || '%'` is served by `gin_trgm_ops`); admin may tune `pg_trgm.similarity_threshold` per session |
| Q-SRCH-4 | Category name suggestions | `category_translations_search_name_trgm_idx ON category_translations USING gin (search_name gin_trgm_ops)` |
| Q-SRCH-5 | SKU search | `product_variants_sku_idx` UNIQUE (exact, case-insensitive via citext); prefix: `product_variants_sku_prefix_idx ON product_variants (lower(sku::text) text_pattern_ops)` |
Both search GIN indexes are built in M3 after the M2 columns exist (columns are created in M2, empty; reindex job fills them) so M2 writes stay cheap. Search filters reuse Q-LIST indexes (same filter engine).
**[verify]** `p95 < 150 ms` suggestions at 5 000 items; tune the similarity threshold with the QA golden set.

## 3. Admin tables

| Q-ID | Query | Index |
|---|---|---|
| Q-ADM-1 | Products list: filter status/category/stock, sort by updated/name | `products_status_updated_idx ON products (status, updated_at DESC, id DESC)`; category filter via `product_categories_category_idx`; low-stock via Q-ADM-4 |
| Q-ADM-2 | Orders list filtered by status/payment/delivery/date, keyset `(placed_at DESC, id DESC)` | `orders_placed_idx ON orders (placed_at DESC, id DESC)`; `orders_status_placed_idx ON orders (status, placed_at DESC, id DESC)`; `orders_payment_status_placed_idx ON orders (payment_status, placed_at DESC, id DESC)`; `orders_delivery_status_placed_idx ON orders (delivery_status, placed_at DESC, id DESC) WHERE delivery_status <> 'not_started'` |
| Q-ADM-3 | Orders by number / customer | `orders (number)` UNIQUE; `orders_customer_placed_idx ON orders (customer_id, placed_at DESC, id DESC) WHERE customer_id IS NOT NULL` (also serves the customer account order history) |
| Q-ADM-4 | Low-stock list `available <= COALESCE(threshold, default)` | `inventory_items_low_idx ON inventory_items (available)` (small table; scan acceptable) |
| Q-ADM-5 | Customers search by name/email/phone | `customers (email)` UNIQUE; `customers_name_trgm_idx ON customers USING gin (lower(full_name) gin_trgm_ops)`; `customers_phone_idx ON customers (phone) WHERE phone IS NOT NULL`; list order `customers_created_idx (created_at DESC, id DESC)` |
| Q-ADM-6 | Audit log viewer: filter actor/entity/action/date, keyset `(at DESC, id DESC)` | `audit_log_at_idx ON audit_log (at DESC, id DESC)`; `audit_log_actor_idx ON audit_log (actor_id, at DESC) WHERE actor_id IS NOT NULL`; `audit_log_entity_idx ON audit_log (entity_type, entity_id, at DESC)`; `audit_log_action_idx ON audit_log (action, at DESC)`; BRIN `audit_log_at_brin ON audit_log USING brin (at)` considered when > 10 M rows |
| Q-ADM-7 | Inventory movements of an item | `inventory_movements_item_idx ON inventory_movements (inventory_item_id, at DESC, id DESC)` |
| Q-ADM-8 | Order timeline and detail children | `order_status_events_order_idx (order_id, at, id)`; `order_lines_order_idx (order_id, position)`; `order_notes_order_idx (order_id, created_at)`; `payments_order_idx (order_id, initiated_at DESC)`; `refunds_payment_idx (payment_id)` |
| Q-ADM-9 | Promotions list / coupons of a promotion / usage | `promotions_status_idx (status, starts_at DESC)`; `coupons_promotion_idx (promotion_id)`; `promotion_redemptions_promotion_idx (promotion_id, created_at DESC)` |
| Q-ADM-10 | Staff list / roles | `staff_users_role_idx (role_id)`; `staff_users (email)` UNIQUE |

## 4. Checkout, payments, jobs (M5/M6)

| Q-ID | Query | Index |
|---|---|---|
| Q-CHK-1 | Reserve stock (`UPDATE … WHERE id=:id AND on_hand - reserved >= :q`) | PK of `inventory_items` |
| Q-CHK-2 | Expiry job: oldest active reservations past `expires_at`, `FOR UPDATE SKIP LOCKED` | `stock_reservations_expiry_idx ON stock_reservations (expires_at) WHERE status = 'active'`; `stock_reservations_order_idx (order_id)` (UNIQUE `(order_id, inventory_item_id)` covers it) |
| Q-CHK-3 | Idempotency lookup / replay | `idempotency_records (scope, key)` UNIQUE; cleanup `idempotency_records_expires_idx (expires_at)` |
| Q-CHK-4 | Webhook dedupe | `payment_events (provider, provider_event_id)` UNIQUE |
| Q-CHK-5 | Unprocessed events retry/reconcile | `payment_events_unprocessed_idx ON payment_events (received_at) WHERE processed_at IS NULL`; `payment_events_payment_idx (payment_id, received_at)` |
| Q-CHK-6 | Payments to reconcile (pending > N min) | `payments_pending_idx ON payments (initiated_at) WHERE status IN ('initiated','pending')`; provider lookup `payments (provider, provider_ref)` UNIQUE partial; the one-open-attempt unique partial index also serves "current attempt of order" |
| Q-CHK-7 | Cart by guest cookie / customer | `carts (guest_token_hash)` UNIQUE; `carts_one_active_per_customer_uq`; cleanup `carts_expires_idx (expires_at) WHERE status = 'active'` |
| Q-CHK-8 | Cart lines of a cart | `cart_lines_cart_idx (cart_id, position)`; `cart_line_children (cart_line_id)` via UNIQUE |
| Q-CHK-9 | Delivery quote by city/district | `delivery_zone_areas (city, district)` UNIQUE NULLS NOT DISTINCT; `delivery_rates (method_id, zone_id)` UNIQUE |
| Q-CHK-10 | Promotion lookup at pricing: active automatic promotions in window; coupon by code | `promotions_active_idx ON promotions (starts_at, ends_at) WHERE status = 'active'`; `coupons (code)` UNIQUE; `promotion_targets_product_idx (product_id) WHERE product_id IS NOT NULL`; `promotion_targets_category_idx (category_id) WHERE category_id IS NOT NULL` |
| Q-CHK-11 | Per-customer limit count | `promotion_redemptions_customer_idx ON promotion_redemptions (promotion_id, customer_id) WHERE status IN ('pending','final') AND customer_id IS NOT NULL`; guest variant on `(promotion_id, guest_email_hash)` |
| Q-CHK-12 | Order status for return page | `orders (number)` UNIQUE |

## 5. Identity (M1)

| Q-ID | Query | Index |
|---|---|---|
| Q-AUTH-1 | Session lookup by token hash | `customer_sessions (token_hash)` / `staff_sessions (token_hash)` UNIQUE |
| Q-AUTH-2 | Revoke all sessions of a subject; cleanup expired | `customer_sessions_customer_idx (customer_id)`; `staff_sessions_staff_idx (staff_user_id)`; `*_sessions_expires_idx (expires_at)` |
| Q-AUTH-3 | Token consume | `auth_tokens (token_hash)` UNIQUE; cleanup `auth_tokens_expires_idx (expires_at)`; per-subject `auth_tokens_customer_idx (customer_id, purpose)` |
| Q-AUTH-4 | Rate limit hit | `rate_limits` PK `(key, window_start)`; cleanup `rate_limits_window_idx (window_start)` |
| Q-AUTH-5 | Recovery code redeem | `staff_recovery_codes (staff_user_id, code_hash)` UNIQUE |
| Q-AUTH-6 | Role permission load | `staff_role_permissions` PK `(role_id, permission_code)` |
| Q-AUTH-7 | Order access by cookie token (G-4) | `order_access_tokens (token_hash)` UNIQUE; FK `(order_id)`; cleanup `(expires_at)` |
| Q-AUTH-8 | Login lock/fail counters by hashed email (G-2) | `rate_limits` PK `(key, window_start)`, keys `login-fail:<realm>:<h>` / `login-lock:<realm>:<h>` |
| Q-ORD-R | Open order reviews (ADR-017) | partial `orders_review_open_idx (review_required_at) WHERE review_required_at IS NOT NULL AND review_resolved_at IS NULL` |
| Q-LOG-1 | Purge and alert counts (ADR-021) | `ops.app_log (ts)`, `ops.app_log (event, ts)` |
| Q-ANA-E | Event purge, erasure (ADR-021) | `analytics.event (occurred_at)`, `(type, occurred_at)`, `(subject_id) WHERE subject_id IS NOT NULL`, `(visitor_id)` |
| Q-CON-1 | Current consent per subject (ADR-021) | `consent_record (customer_id, purpose, recorded_at DESC, id DESC) WHERE customer_id IS NOT NULL`; `(visitor_id, purpose, recorded_at DESC, id DESC) WHERE visitor_id IS NOT NULL` (ordered by `(recorded_at, id)`, MG-043) |
| Q-MED-1 | JPEG fallback per asset for `<picture>` (ADR-020, MG-043) | `media_variants_one_jpeg_uq` UNIQUE `(asset_id) WHERE format = 'jpeg'` (also enforces one JPEG per asset) |

## 6. Analytics aggregates (M10)

Definitions (S10.1): revenue counts orders with `paid_at IS NOT NULL AND NOT is_test`, minus `refunds.amount_minor` of `succeeded` refunds, bucketed by Baku day.

| Q-ID | Query | Index |
|---|---|---|
| Q-ANA-1 | Revenue / orders / AOV by Baku day, week, month in a range | `orders_paid_baku_day_idx ON orders (((paid_at AT TIME ZONE 'Asia/Baku')::date)) INCLUDE (total_minor) WHERE paid_at IS NOT NULL AND NOT is_test` (immutable expression: `AT TIME ZONE` with a literal zone on `timestamptz`) — created `CONCURRENTLY` in M10; week/month roll up from day buckets |
| Q-ANA-2 | Order status funnel by placed day | `orders_placed_baku_day_idx ON orders (((placed_at AT TIME ZONE 'Asia/Baku')::date), status) WHERE NOT is_test` |
| Q-ANA-3 | Top products/boxes/categories | `order_lines_product_idx ON order_lines (product_id, order_id) WHERE product_id IS NOT NULL`; join to `orders` via PK; category via `product_categories` (current categories; documented limitation, snapshots do not store category) |
| Q-ANA-4 | Promotion usage report | `promotion_redemptions_promotion_idx` + `orders` PK; counts only `status='final'` |
| Q-ANA-5 | Refund totals per day | `refunds_completed_idx ON refunds (completed_at) WHERE status = 'succeeded'` |
| Q-ANA-6 | Low-stock widget | Q-ADM-4 |
Analytics queries run with `SET LOCAL statement_timeout = '30s'`. If any dashboard query exceeds 300 ms p95 at 100 k orders, add a daily summary table (`analytics_daily`) refreshed by a job — not before evidence.

## 7. Content (M9)

| Q-ID | Query | Index |
|---|---|---|
| Q-CMS-1 | Page by slug | `content_page_translations (locale, slug)` UNIQUE; `content_pages (code)` UNIQUE |
| Q-CMS-2 | Homepage blocks live now, ordered | `homepage_blocks_live_idx ON homepage_blocks (position) WHERE status = 'published'` (window filtered in query) |
| Q-CMS-3 | Navigation by location | `navigation_items_location_idx (location, parent_id, position)` |
| Q-CMS-4 | Sitemap (published products/categories/pages with `updated_at`) | `products_published_idx` (Q-LIST-1) (category status index deferred to M9 if the sitemap plan needs it) |
| Q-CMS-5 | Go-live blocker: placeholder legal pages | `content_pages_placeholder_idx ON content_pages (id) WHERE is_placeholder` |

## 8. Housekeeping / jobs

`customer_sessions`/`staff_sessions` `(expires_at)`, `idempotency_records (expires_at)`, `rate_limits (window_start)`, `carts (expires_at)`, `auth_tokens (expires_at)` (above). Deletes run in batches of ≤ 1 000 by `id` ranges with `pg_sleep` throttle; none of these tables are append-only.

## 9. Foreign-key indexes not covered above

Postgres does not index FK columns automatically. In addition to PK/UNIQUE prefixes already present: `product_variants (product_id, position)` (Q-LIST-5), `product_categories (category_id, product_id)`, `product_media (media_id)` (RESTRICT checks on media delete), `category_translations`/others PK prefixes, `categories (image_media_id) WHERE image_media_id IS NOT NULL`, `products (primary_category_id)` (RESTRICT checks on category delete), `attribute_options (attribute_id, position)`, `product_attribute_values (product_id, attribute_id)`, `product_attribute_values (variant_id) WHERE variant_id IS NOT NULL`, `discovery_step_options (attribute_option_id)`, `discovery_step_options (category_id)`, `gift_box_compositions (packaging_option_id)`, `cart_lines (variant_id)`, `cart_lines (packaging_option_id) WHERE packaging_option_id IS NOT NULL`, `order_lines (variant_id) WHERE variant_id IS NOT NULL`, `shipments (delivery_method_id)`, `payments (order_id, initiated_at DESC)`, `refunds (order_id)`, `inventory_movements (order_id) WHERE order_id IS NOT NULL`, `inventory_movements (reservation_id) WHERE reservation_id IS NOT NULL`, `promotion_redemptions (order_id)`, `coupons (promotion_id)`, `navigation_items (category_id) / (page_id)` partial on NOT NULL, `staff_users (invited_by_staff_id) WHERE … IS NOT NULL`.
CI check: a test queries `pg_constraint` for FK columns without a leading-column index and fails with the list (allow-list kept in `src/db/tests/fk-index.allowlist.json` for deliberate omissions).

## 10. Indexes deliberately not created
- No index on low-cardinality `status` alone (only as leading column with a sort key or as a partial predicate).
- No index on `audit_log.before/after` (jsonb) — no query needs it.
- No `jsonb_path_ops` GIN on `homepage_blocks.payload` — read by position only.
- No vector index (reserved for AI phase; `pgvector` not installed).

## 11. Maintenance
- `autovacuum` defaults fine except `inventory_items` and `rate_limits` (hot rows): `ALTER TABLE … SET (autovacuum_vacuum_scale_factor = 0.02, fillfactor = 80)` for `inventory_items` (HOT updates; `reserved`/`on_hand` columns are not indexed — `available` generated column is indexed only through the partial `WHERE available > 0` index, which *does* prevent HOT updates on stock changes; accepted: table has ≤ a few thousand rows).
- `REINDEX CONCURRENTLY` GIN search indexes only after bulk reindex; `ANALYZE` after seed/import.
- Weekly job logs `pg_stat_user_indexes` rows with `idx_scan = 0` older than 30 days for DBA review.
