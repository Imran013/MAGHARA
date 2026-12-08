# MAĞARA — Logical Domain Model

- Status: Proposed (MG-012, 2026-12-08). Logical level only: the **database-administrator** designs the physical schema (types, indexes, partitioning, constraints naming, translation-table layout) from this document and owns migrations.
- Conventions (ADR-003, ADR-013): UUIDv7 ids; `timestamptz`; money = integer qəpik + currency `AZN`; translatable fields marked **(T)** are locale-keyed (`az` required, others optional later); every table has `created_at`, `updated_at`; mutable admin-edited entities have a `version` integer for `ETag`/`If-Match`; demo rows carry `is_demo`.

## 1. Bounded areas and entities

### Identity and access
| Entity | Key attributes | Relationships / invariants |
|---|---|---|
| Customer | email (unique, case-insensitive), password_hash, full_name, phone (E.164, optional), email_verified_at, marketing_consent(+at), status (`active`,`disabled`,`anonymised`) | 1–N CustomerAddress, Session, Order |
| CustomerAddress | label, recipient_name, phone, city, district, street_line, building, apartment, notes, is_default | belongs to Customer; ≤ 10 per customer; one default |
| StaffUser | email (unique), password_hash, full_name, status (`invited`,`active`,`disabled`), totp_secret_enc, totp_enabled_at, last_login_at | N–1 StaffRole; never linked to Customer |
| StaffRole | name (unique), description, is_system | holds a set of permission codes (code-defined catalog, `api-contracts.md` §4); at least one active Owner must exist |
| RecoveryCode | code_hash, used_at | belongs to StaffUser |
| Session | realm (`customer`/`staff`), token_hash (unique), subject_id, expires_at, last_seen_at, ip (truncated), user_agent_hash, two_factor_verified | customer or staff by realm |
| AuthToken | purpose (`email_verify`,`password_reset`,`staff_invite`), token_hash, subject, expires_at, used_at | single use |
| RateLimitBucket | key, window_start, count | unique (key, window_start) |
| AuditLog | at, actor_type/actor_id, permission, action, entity_type, entity_id, before (redacted JSON), after (redacted JSON), request_id, ip | append-only (no UPDATE/DELETE for the app role) |

### Catalog
| Entity | Key attributes | Relationships / invariants |
|---|---|---|
| Category | name (T), slug (T), description (T), parent_id, position, status (`draft`,`published`), image, SEO title/description (T) | tree (no cycles); slug unique among siblings |
| Product | kind (`standard`,`gift_box`), name (T), slug (T, unique), description (T), status (`draft`,`published`,`archived`), primary_category_id, box_eligible (bool), featured, SEO fields (T), search_text, search_vector | N–M Category via ProductCategory (exactly one primary); 1–N ProductVariant (≥ 1); N–M MediaAsset via ProductMedia (ordered) |
| ProductVariant | sku (unique), price_minor, compare_at_minor (null or > price), weight_g, position, status | belongs to Product; has 0–1 InventoryItem (standard kind); option values for variant axes |
| Attribute | code (unique), name (T), type (`single_select`,`multi_select`,`number`,`boolean`,`text`), unit, is_filterable, is_discovery, show_on_pdp, is_variant_axis, position | 1–N AttributeOption |
| AttributeOption | value label (T), code, position | belongs to Attribute (select types) |
| ProductAttributeValue | product_id or variant_id, attribute_id, option_id / number / boolean / text (T) | type must match attribute; variant-axis attributes only on variants |
| MediaAsset | storage key, mime, width, height, bytes, sha256, alt (T), variants (list) | referenced by products, categories, packaging, content |
| SlugRedirect | entity_type, old_slug, entity_id | 301 from old to current slug |

### Gift boxes
| Entity | Key attributes | Relationships / invariants |
|---|---|---|
| PackagingOption | name (T), description (T), capacity_slots, price_minor, sku (unique), status, builder_visible | has InventoryItem; media |
| GiftBoxComposition | product_id (kind `gift_box`), packaging_option_id | 1–N GiftBoxComponent; the gift box's single variant holds its price |
| GiftBoxComponent | variant_id (standard product), quantity ≥ 1 | availability of a gift box = all components and packaging available in required quantities |
| (Custom box) | not a catalog entity: a CartLine/OrderLine of type `custom_box` with packaging + children + gift_message (≤ 300 chars) | sum of child quantities ≤ capacity_slots; children must be `box_eligible`, published, in stock |

### Discovery and facets
| Entity | Key attributes | Relationships / invariants |
|---|---|---|
| DiscoveryFlow | name, status, is_active | at most one active flow |
| DiscoveryStep | position, title (T), helper text (T), type (`attribute`,`category_set`,`price_band`), attribute_id, is_skippable, selection (`single`,`multi`) | belongs to flow; ordered |
| DiscoveryStepOption | position, label (T), attribute_option_id / category_id / min_minor–max_minor, media | belongs to step; type matches step |
| CategoryFacet | category_id, attribute_id (or built-in `price`, `availability`), position, display (`checkbox`,`range`,`swatch`) | ordered per category |

### Inventory
| Entity | Key attributes | Relationships / invariants |
|---|---|---|
| InventoryItem | sku ref (variant or packaging), on_hand ≥ 0, reserved ≥ 0, low_stock_threshold | `reserved ≤ on_hand` (check); available = on_hand − reserved |
| InventoryMovement | type (`adjustment`,`reservation`,`release`,`sale`,`return`), quantity (signed), reason, order_id, actor | append-only ledger; on_hand/reserved change only together with a movement |
| StockReservation | order_id, inventory_item_id, quantity, expires_at, status (`active`,`converted`,`released`) | created in the order transaction |

### Cart
| Entity | Key attributes | Relationships / invariants |
|---|---|---|
| Cart | owner: customer_id or guest_token_hash, coupon_code, expires_at | one active cart per customer; guest carts expire (Q-15) |
| CartLine | type (`variant`,`custom_box`), variant_id or packaging_option_id, quantity, gift_message | ≤ 50 lines; quantity ≤ max per line setting |
| CartLineChild | variant_id, quantity | only for `custom_box` lines |

Prices are never stored on the cart; they are computed on read.

### Delivery
| Entity | Key attributes | Relationships / invariants |
|---|---|---|
| DeliveryZone | name (T), areas (city/district list), position, status | |
| DeliveryMethod | code, name (T), type (`courier`,`pickup`), description (T), lead_time text (T), status | |
| DeliveryRate | method_id, zone_id, price_minor, free_over_minor (nullable) | unique (method, zone) |
| PickupPoint | name (T), address (T), hours (T), status | for `pickup` methods |

### Orders, payments, promotions
| Entity | Key attributes | Relationships / invariants |
|---|---|---|
| Order | number (unique, human), customer_id (nullable for guests), contact email/phone/name (snapshot), status, payment_status, delivery_status, subtotal/discount/delivery/tax/total (minor), currency, is_test, placed_at, notes_customer | 1–N OrderLine, Payment, OrderStatusEvent, OrderNote; 1 OrderAddress; 1 Shipment; totals = Σ lines − discounts + delivery (check in tests and DB where practical) |
| OrderLine | type, product/variant/packaging refs (nullable after deletion), name/sku snapshot, unit_price_minor, quantity, line_discount_minor, tax_minor, gift_message | `custom_box` lines have OrderLineChild rows |
| OrderLineChild | variant ref, name/sku snapshot, unit_price_minor, quantity | |
| OrderAddress | snapshot of address fields | immutable after placement |
| Shipment | delivery_method/zone snapshot, price_minor, pickup_point snapshot, tracking_note, status timestamps | one per order at launch |
| OrderStatusEvent | kind (`order`,`payment`,`delivery`), from, to, actor (customer/staff/system/provider), reason, at | append-only timeline (customer-visible subset) |
| OrderNote | staff author, text | internal only |
| Payment | provider, provider_ref, amount_minor, currency, status, is_test, idempotency_key, initiated_at, completed_at | 1–N PaymentEvent, Refund |
| PaymentEvent | provider_event_id (unique per provider), type, amount_minor, payload_redacted, received_at, processed_at | idempotency for webhooks |
| Refund | amount_minor ≤ captured − refunded, reason, mode (`provider`,`manual`), staff actor, provider_ref | |
| Promotion | name (T, customer-visible), type (`order_percent`,`order_fixed`,`item_percent`,`item_fixed`,`free_delivery`), value, trigger (`automatic`,`coupon`), starts_at, ends_at, min_subtotal_minor, usage_limit_total, usage_limit_per_customer, priority, status | N–M targets (products/categories) for item types |
| Coupon | code (unique, case-insensitive), promotion_id, status | |
| PromotionRedemption | promotion_id, coupon_id, order_id, customer_id/guest email hash, amount_minor, status (`pending`,`final`,`released`) | counted toward limits when `final` (order paid) |
| IdempotencyRecord | key, scope (actor), request_hash, response, expires_at | unique (scope, key) |

### Content and settings
| Entity | Key attributes | Relationships / invariants |
|---|---|---|
| ContentPage | slug (T), title (T), body_markdown (T), kind (`info`,`legal`), status, SEO fields (T), is_placeholder | legal pages with `is_placeholder` block go-live check |
| HomepageBlock | type (`hero`,`collection`,`category_tiles`,`banner`,`rich_text`), payload JSON (Zod-validated, T inside), position, starts_at/ends_at, status | |
| NavigationMenu / NavigationItem | location (`header`,`footer`), label (T), target (category/page/url), position | |
| StoreSetting | key, typed value, updated_by | keys listed in `open-questions.md` "Where it lives = Admin → Settings" |

## 2. Key relationships (summary)
Category ⟷ Product (N–M, one primary) · Product → ProductVariant (1–N) → InventoryItem (0–1) · Product(gift_box) → GiftBoxComposition → GiftBoxComponent → ProductVariant · PackagingOption → InventoryItem · Attribute → AttributeOption → ProductAttributeValue ← Product/Variant · DiscoveryFlow → DiscoveryStep → DiscoveryStepOption → AttributeOption/Category · Customer → Cart/Order/Address · Order → OrderLine/Payment/Shipment/StatusEvent · Promotion → Coupon/Redemption → Order · StaffUser → StaffRole → permissions · everything admin-mutated → AuditLog.

## 3. Invariants enforced on the server (and in the DB where possible)
1. Price, discount, delivery fee, tax, and total are computed only by `pricing` from current DB data; client-sent amounts are ignored.
2. Stock: `0 ≤ reserved ≤ on_hand`; reservation uses a single conditional `UPDATE … WHERE on_hand - reserved >= :qty`; a gift box reserves each component and the packaging.
3. Order lines and addresses are immutable snapshots after placement.
4. Payment `paid` requires a verified provider event or status query with matching amount and currency.
5. Promotion usage limits are checked at placement and finalised at payment in the same transaction as the payment transition.
6. Every staff mutation writes one AuditLog row in the same transaction.

## 4. State machines (single implementation: `src/server/orders/state-machine.ts`)

**Order status**
`pending_payment` → `confirmed` (payment `paid`, or COD order accepted) → `processing` → `completed` (delivery `delivered`)
`pending_payment` → `expired` (reservation timeout, job) | `cancelled` (customer abandon/staff)
`confirmed` | `processing` → `cancelled` (staff; releases stock; requires refund record if paid)

**Payment status**
`initiated` → `pending` → `paid` | `failed` | `cancelled`; `initiated|pending` → `expired`; `paid` → `partially_refunded` → `refunded`; any → `failed_verification` (amount/currency mismatch; alert, manual review).

**Delivery status**
`not_started` → `preparing` → `out_for_delivery` → `delivered`; `out_for_delivery` → `failed_attempt` → `out_for_delivery` | `returned`; pickup: `preparing` → `ready_for_pickup` → `delivered`.
Delivery transitions allowed only when order is `confirmed`/`processing`; `delivered` moves the order to `completed`.

Every transition writes an `OrderStatusEvent`; forbidden transitions return 409 `invalid-state-transition`.

## 5. Reserved for the AI phase (do not create now)
No embedding tables or vector columns. The AI phase will add, e.g., `item_embeddings(item_id, model, version, chunk, vector)` fed by `catalog.item.changed`; nothing in this model needs to change for that.
