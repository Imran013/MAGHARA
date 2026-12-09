# MAĞARA — Entity-Relationship Diagrams (by module)

Companion to [schema.md](schema.md) (authoritative for columns and constraints). Diagrams show keys and the most important columns only; every `*_translations` table (PK `(<entity>_id, locale)`) is drawn once per module as `translations` for readability. `PK` = `uuid` UUIDv7 unless noted.

## 1. Identity and access (M1)

```mermaid
erDiagram
  customers ||--o{ customer_addresses : "has (max 10)"
  customers ||--o{ customer_sessions : "has"
  customers ||--o{ auth_tokens : "email_verify / password_reset"
  staff_roles ||--o{ staff_users : "assigned (RESTRICT)"
  staff_roles ||--o{ staff_role_permissions : "grants"
  permissions ||--o{ staff_role_permissions : "code"
  staff_users ||--o{ staff_sessions : "has"
  staff_users ||--o{ staff_recovery_codes : "has"
  staff_users ||--o{ auth_tokens : "staff_invite"
  staff_users ||--o{ audit_log : "actor_id (no FK)"
  customers {
    uuid id PK
    citext email UK
    text status "active|disabled|anonymised"
    int version
  }
  staff_users {
    uuid id PK
    citext email UK
    uuid role_id FK
    text status "invited|active|disabled"
    bytea totp_secret_enc
    bigint totp_last_used_step
  }
  staff_roles {
    uuid id PK
    citext name UK
    bool is_system
    bool is_owner "exactly one"
  }
  permissions { text code PK }
  customer_sessions { bytea token_hash UK
    timestamptz absolute_expires_at }
  orders ||--o{ order_access_tokens : "guest access (G-4)"
  order_access_tokens { bytea token_hash UK
    text origin }
  customers ||--o{ consent_record : "consent (ADR-021)"
  customers ||--o{ analytics_subject : "subject ids (ADR-021)"
  staff_sessions { bytea token_hash UK }
  audit_log {
    uuid id PK
    timestamptz at
    text actor_type
    uuid actor_id
    text action
    jsonb before
    jsonb after
  }
```
`audit_log` is append-only (privileges + triggers, schema.md §3).

## 2. Catalog and media (M2, search columns M3)

```mermaid
erDiagram
  categories ||--o{ categories : "parent_id (tree, depth<=4)"
  categories ||--o{ product_categories : ""
  products ||--o{ product_categories : "N-M"
  categories ||--o{ products : "primary_category_id"
  products ||--|{ product_variants : "1..N (RESTRICT delete for stocked)"
  products ||--o{ product_media : "ordered"
  media_assets ||--o{ product_media : ""
  media_assets ||--o{ media_variants : "AVIF/WebP sizes"
  attributes ||--o{ attribute_options : ""
  attributes ||--o{ product_attribute_values : "RESTRICT"
  attribute_options ||--o{ product_attribute_values : "RESTRICT"
  products ||--o{ product_attribute_values : ""
  product_variants ||--o{ product_attribute_values : "axis attrs only"
  products ||--o{ slug_redirects : ""
  categories ||--o{ slug_redirects : ""
  products ||--o{ product_translations : "az: name, slug, search_*"
  categories ||--o{ category_translations : "az: name, slug"
  products {
    uuid id PK
    text kind "standard|gift_box"
    text status "draft|published|archived"
    uuid primary_category_id FK
    bool box_eligible
    money price_from_minor
  }
  product_variants {
    uuid id PK
    uuid product_id FK
    text product_kind
    citext sku UK
    money price_minor
    money compare_at_minor
  }
  product_translations {
    uuid product_id PK
    text locale PK
    text slug "UK per locale; claimed in slug_registry (unique per type across locales)"
    text search_name
    text search_text
    tsvector search_vector "generated"
  }
  product_attribute_values {
    uuid id PK
    uuid product_id FK
    uuid variant_id FK
    uuid attribute_id FK
    text attribute_type
    uuid option_id FK
    numeric value_number
  }
```

## 3. Inventory, gift boxes, discovery (M2/M3/M4/M5)

```mermaid
erDiagram
  product_variants ||--o| inventory_items : "standard kind only"
  packaging_options ||--o| inventory_items : ""
  inventory_items ||--o{ inventory_movements : "append-only ledger"
  inventory_items ||--o{ stock_reservations : ""
  orders ||--o{ stock_reservations : "UK(order, item)"
  stock_reservations ||--o{ inventory_movements : ""
  packaging_options ||--o{ gift_box_compositions : ""
  products ||--o| gift_box_compositions : "kind=gift_box"
  gift_box_compositions ||--|{ gift_box_components : ""
  product_variants ||--o{ gift_box_components : "standard only"
  discovery_flows ||--|{ discovery_steps : "ordered"
  discovery_steps ||--|{ discovery_step_options : ""
  attributes ||--o{ discovery_steps : "type=attribute"
  attribute_options ||--o{ discovery_step_options : ""
  categories ||--o{ discovery_step_options : "category_set"
  categories ||--o{ category_facets : ""
  attributes ||--o{ category_facets : ""
  inventory_items {
    uuid id PK
    uuid variant_id UK
    uuid packaging_option_id UK
    int on_hand "CHECK >=0"
    int reserved "CHECK 0..on_hand"
    int available "generated"
  }
  inventory_movements {
    uuid id PK
    text type
    int delta_on_hand
    int delta_reserved
    uuid reservation_id FK
  }
  stock_reservations {
    uuid id PK
    uuid order_id FK
    uuid inventory_item_id FK
    int quantity
    text status "active|converted|released"
    timestamptz expires_at
  }
```

## 4. Cart, delivery (M5)

```mermaid
erDiagram
  customers ||--o| carts : "one active"
  carts ||--o{ cart_lines : "max 50"
  cart_lines ||--o{ cart_line_children : "custom_box only"
  product_variants ||--o{ cart_lines : ""
  packaging_options ||--o{ cart_lines : "custom_box"
  product_variants ||--o{ cart_line_children : "standard only"
  delivery_zones ||--o{ delivery_zone_areas : "city/district"
  delivery_methods ||--o{ delivery_rates : ""
  delivery_zones ||--o{ delivery_rates : ""
  delivery_methods ||--o{ pickup_points : "type=pickup"
  carts {
    uuid id PK
    uuid customer_id FK
    bytea guest_token_hash UK
    text status
    timestamptz expires_at
  }
```

## 5. Orders, payments, promotions (M5, M6, M8)

```mermaid
erDiagram
  customers ||--o{ orders : "nullable (guest)"
  orders ||--|{ order_lines : "immutable"
  order_lines ||--o{ order_line_children : "custom_box"
  orders ||--|| order_addresses : "snapshot"
  orders ||--o| shipments : "one at launch"
  orders ||--o{ order_status_events : "append-only"
  orders ||--o{ order_notes : "append-only"
  orders ||--o{ payments : "attempts; <=1 open"
  payments ||--o{ payment_events : "UK(provider,event_id)"
  payments ||--o{ refunds : ""
  promotions ||--o{ coupons : "trigger=coupon"
  promotions ||--o{ promotion_targets : ""
  promotions ||--o{ promotion_redemptions : ""
  coupons ||--o{ promotion_redemptions : ""
  orders ||--o{ promotion_redemptions : "UK(promotion, order)"
  orders {
    uuid id PK
    text number UK
    text status
    text payment_status
    text delivery_status
    money subtotal_minor
    money discount_minor
    money delivery_minor
    money total_minor
    bool is_test
  }
  payments {
    uuid id PK
    uuid order_id FK
    text provider
    text provider_ref
    money amount_minor
    money verified_amount_minor
    money refunded_minor
    text status
  }
  payment_events {
    uuid id PK
    text provider
    text provider_event_id "UK with provider"
    text outcome
    timestamptz processed_at
  }
  promotions {
    uuid id PK
    text type
    bigint value
    int usage_limit_total
    int used_count "CHECK <= limit"
  }
```

## 6. Content, settings, platform (M0, M9)

```mermaid
erDiagram
  content_pages ||--o{ content_page_translations : "slug UK per locale"
  content_pages ||--o{ navigation_items : "target_type=page"
  categories ||--o{ navigation_items : "target_type=category"
  navigation_items ||--o{ navigation_items : "parent_id"
  content_pages ||--o{ slug_redirects : ""
  locales ||--o{ content_page_translations : ""
  staff_users ||--o{ store_settings : "updated_by"
  homepage_blocks { uuid id PK
    text type
    jsonb payload
    int position }
  store_settings { text key PK
    jsonb value }
  idempotency_records { uuid id PK
    text scope
    uuid key "UK with scope" }
  rate_limits { text key PK
    timestamptz window_start PK
    int count }
  number_sequences { text scope PK
    bigint last_value }
```
`locales(code)` is referenced by every `*_translations.locale` (omitted from the other diagrams). `pgboss.*` tables are owned by pg-boss (ADR-008) and not modelled here.
