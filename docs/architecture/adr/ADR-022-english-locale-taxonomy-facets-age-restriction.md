# ADR-022 — English locale, open category taxonomy with brand/price facets, single gifts vs boxes, age-restricted categories

- Status: Accepted (2026-12-09; verified by security-engineer; implements the owner's 2026-12-09 design feedback — English version, category/brand/price filters, single gifts, age gate) · Date: 2026-12-09 · Task: MG-032 · Deciders: software-architect, Team Lead (owner request). Amends ADR-010 (i18n: second locale, URL prefix), ADR-013 (locale-keyed content: `en` populated; per-locale normalisation), ADR-007 (per-locale search documents), ADR-014 (emails per locale), ADR-015 (2) (slug uniqueness tightened across locales) and the catalog/order parts of `domain-model.md`. **Security-relevant (new public query surface, locale routing and redirects, age attestation): security-engineer verification.** Not legal advice.

## Context
Owner request (2026-12-09, MG-031/MG-032): (1) an English version of the site; (2) many categories (drinks, cigars, …): when adding e.g. a cigar to a box the customer picks the category and filters by brand and price; (3) single gifts are sold too and need their own tab; (4) the gift-box tab must show all boxes. Alcohol and tobacco are age-restricted goods whose online sale in Azerbaijan may need licences and may be restricted (open legal question Q-31).

Current state: M0 is in progress. Platform migrations exist (`locales` seeded with `az`); catalog, order and content tables are designed (`docs/architecture/database/schema.md`) but **not yet migrated**, so catalog/order DDL changes below cost only documentation. The DBA already chose side translation tables `<entity>_translations(<entity>_id, locale, …)` with per-locale search columns and `locales` as the FK target. Categories are already admin data (tree, depth ≤ 4) and `category_facets` already supports `attribute`, `price` and `availability`.

## Options

**A. Locale routing**
1. **Prefix for non-default locales (`/en/...`), `az` unprefixed (next-intl `localePrefix: 'as-needed'`)** — keeps every existing `az` URL; one URL per page per locale; cacheable by path.
2. Prefix every locale (`/az/...`, `/en/...`) — breaks/redirects every `az` URL; no benefit.
3. Subdomain or cookie/`Accept-Language` negotiation on the same URL — subdomain adds a third origin (cookies, CSP, Caddy site); negotiation makes one URL serve two languages (bad for SEO, needs `Vary`, cache-poisoning surface).

**B. Translated content storage**
1. **Translation side tables (already designed)** — adding `en` = rows, not DDL; per-locale unique slugs and per-locale search/GIN indexes work; `az` NOT NULL constraints stay simple.
2. Per-locale columns (`name_az`, `name_en`) — DDL per locale, doubled indexes, wider rows.
3. `jsonb` `{az, en}` per field — no per-locale unique slug constraint, weak typing, hard trigram/GIN indexing.

**C. Brand**
1. **`Brand` entity + `products.brand_id` FK + built-in facet kind `brand`** — FK integrity, one place to rename a brand, stable brand slug in filter URLs, ready for brand pages later.
2. A `brand` select attribute (existing Attribute model) — no new table, but "brand" becomes a convention, needs per-category facet rows to appear, cannot be required/validated as a product field, and brand pages later would need a migration.

**D. Age restriction source**
1. **Flag on the category, inherited by descendants and by every product in a flagged category** — matches how staff think ("the Cigars category is 18+"), one switch per category.
2. Flag per product — easy to forget on one item; no single switch.

## Decision

### 1. English locale (`az` default + `en`) — in launch scope

**1.1 Routing (amends ADR-010).**
- **next-intl ≥ 4.9.1** (CVE-2026-40299, open redirect in `as-needed` mode; the pinned 4.16.4 is patched). next-intl `routing`: `locales: ['az','en']`, `defaultLocale: 'az'`, `localePrefix: 'as-needed'`, **`localeDetection: false`** (no `Accept-Language` redirects, no locale cookie: the URL alone decides the language), localised `pathnames` for fixed segments. `az` URLs stay exactly as in `docs/design/information-architecture.md`; `en` URLs are `/en/` + English fixed segments, e.g. `/kataloq` ↔ `/en/catalog`, `/hediyye-qutulari` ↔ `/en/gift-boxes`, `/mehsul/{slug}` ↔ `/en/product/{slug}`, `/oz-qutunu-yarat` ↔ `/en/build-your-box`. Final English segments are set by ui-ux-designer/seo-engineer in the IA; architecture fixes only the rule.
- The locale is taken **only** from the path segment and matched against the `LOCALES` constant. An unknown prefix (e.g. `/ru/...`) is a normal 404, never a redirect. Values written to `<html lang>`, `Content-Language`, `hreflang` and redirect targets come from the constant, never from the raw path. `proxy.ts` composes next-intl routing after the host gate and before the CSP nonce step; `/api/**` and `ADMIN_ORIGIN` are excluded from locale routing. The next-intl middleware runs with **`alternateLinks: false`** (no `Link` header built from the request); `canonical` and `hreflang` URLs are absolute and built from `APP_ORIGIN`, never from `Host` or `X-Forwarded-*`.
- The admin UI stays Azerbaijani-only (no prefix on `ADMIN_ORIGIN`); staff edit both locales of content there.
- A language switcher links to the **other locale's canonical URL** of the current page (from `alternates`, §1.4); it never rewrites the current path textually.

**1.2 Content storage (confirms the DBA's layout; amends ADR-013).** Translation side tables (`<entity>_translations`, PK `(<entity>_id, locale)`, `locale → locales`). A migration seeds `locales('en', is_default=false, is_enabled=true)`. `az` row is required for every translatable entity (unchanged); `en` row is optional. An `en` row requires at least `name`/`title` and `slug`; its other fields are optional and fall back per field to `az`. Homepage block payloads and other Zod-validated JSON keep locale-keyed strings `{ az: string, en?: string }`.

**1.3 Slugs per locale (tightens ADR-015 (2)).** Slugs are per locale **and a slug value identifies at most one entity per entity type across all locales** (the same entity may reuse one slug in both locales, e.g. a brand-name product). The DBA chooses the mechanism (trigger on the translation tables or a slug registry table); `slug_redirects` already carries `locale`. English slugs use `slugifyAz` (a superset of ASCII slugification). Resolution for `/{locale}/…/{slug}`: find the entity by slug in any locale; its canonical slug for the requested locale is the `en` row's slug if it exists, else the `az` slug; any other known slug (other locale, or `slug_redirects`) answers **301** to the canonical path. Published state and storefront visibility (§4) are checked **before** redirecting: a non-visible entity returns 404 for every slug (current, other locale, or `slug_redirects`). `Location` is a relative path starting with exactly one `/`, built from the route template + the `LOCALES` prefix + the DB canonical slug re-checked against the slug rule; the query string is dropped or rebuilt from allowlisted params only.

**1.4 Fallback and SEO.**
- An entity "has English" when its `en` row exists. Without it, the `en` page renders the `az` text (marked `lang="az"` on the fallback element), is `noindex,follow`, has `canonical` → the `az` URL, is left out of the `en` sitemap, and has no `hreflang` pair. With it: self-canonical, `hreflang` `az`, `en`, and `x-default` → `az`.
- Per-field fallback inside a translated entity (e.g. missing `en` description) renders the `az` value with `lang="az"`.
- Sitemap index `/sitemap.xml` → `/sitemap-az.xml`, `/sitemap-en.xml` (published only; `en` only for entities with an `en` row; `hreflang` alternates in the sitemap).
- Detail responses (product, gift box, category, page) include `alternates: { az: "<path>", en: "<path>" | null }` and `contentLocale` (the locale the main text came from). seo-engineer confirms the details in S9.4.

**1.5 API.** Storefront endpoints accept `locale` (`az`|`en`, Zod enum, default `az`) as a query parameter (cache key stays the URL; no `Accept-Language` negotiation, no `Vary`). Text fields come in the requested locale with per-field `az` fallback; each item carries `contentLocale`. Admin translatable fields are `{ "az": "…", "en": "…" | null }` (`az` required, `en` optional; sending `en: null` deletes the `en` row). Problem `title`/`detail` stay English; the UI translates by `type` and `errors[].code`.

**1.6 Search (amends ADR-007).** One dispatcher `normalizeSearchText(text, locale)`: `az` → `normalizeAz` (unchanged); `en` → `normalizeEn` (NFKC, default lowercase, strip combining marks, fold `ə→e`, `ı→i`, collapse non-alphanumerics), so Azerbaijani words typed on the English site still fold the same way. `buildSearchDocument(item, locale)` fills the search columns of each translation row; the `en` document also contains the `az` name so names typed in Azerbaijani match. Queries: the `az` site searches `az` rows only (ADR-007 unchanged); the `en` site searches `en` and `az` rows, keeps the best-ranked row per item (`DISTINCT ON`), adds a small boost for `en` rows, and shows text in `en` with fallback. FTS config stays `simple` for both locales (no stemming); revisit with the golden query set. `search:reindex` rebuilds all locales.

**1.7 Formatting.** `formatMoney(amount, locale)` and date helpers take the locale (`az-AZ`, `en`); currency AZN and `Asia/Baku` unchanged; the designer owns the presentation. Messages in `src/messages/{az,en}.json`; a CI check fails when the key sets differ.

**1.8 Emails per locale (amends ADR-014).** `customers.preferred_locale` (set at registration from the site locale; editable in profile) and `orders.locale` (the request locale at placement). Order emails use `orders.locale`; account emails use `preferred_locale`; token emails (reset, verify) use the locale of the triggering request (passed in the job payload). Templates per locale with `az` fallback; links use that locale's URLs. Staff emails stay `az`.

**1.9 Admin editing.** Every translatable form has `AZ | EN` tabs with a completeness badge; `az` fields required, `en` optional; list views offer a "missing EN" filter; publish never requires `en`. The `en` slug is suggested from the `en` name and editable.

**1.10 Cost.** About 12–16 engineer-days across milestones (routing and proxy composition 1–2, repositories with fallback and alternates 2–3, admin locale tabs 2–3, per-locale search and reindex 1–2, email templates per locale 1, sitemap/hreflang 1, tests 3–4), plus about 400–600 UI strings to translate. That is proportionate, and later retrofitting would touch every route, so English is **in launch scope**. Translating catalog and CMS content is owner/content work (Q-32); English pages without content fall back safely (§1.4), so missing translations do not block go-live.

### 2. Open category taxonomy with brand and price facets

**2.1 Categories are data** (unchanged): admin-managed tree, depth ≤ 4, ordered, draft/published. A `category` filter matches products assigned to that category **or any descendant**.

**2.2 Brand entity (new).** `Brand`: `name` (not translated: proper noun; ≤ 80, unique case-insensitive), `slug` (single, not per locale; unique; slug rule), `is_demo`, `version`, timestamps. `products.brand_id` nullable FK `ON DELETE RESTRICT` (deleting a brand in use fails). Gift boxes normally have no brand. Admin CRUD `/admin/brands` (`catalog.read`/`catalog.write`, audited). Logos and brand pages are not in scope (additive later).

**2.3 Facet configuration.** `category_facets.kind` gains `brand` (checkbox). Effective facet list of a category = its own rows if it has any, else the nearest ancestor's, else the code default **[brand, price]**. Launch facets: brand (multi-select) and price (range); `availability` and attribute facets keep working.

**2.4 Listing query `GET /api/v1/products`** (keeps the existing camelCase parameter style of api-contracts instead of `brand[]`/`price_min`):

| Param | Validation (Zod, strict) | Semantics |
|---|---|---|
| `locale` | enum `az`,`en`; default `az` | text locale (§1.5) |
| `category` | slug rule `^[a-z0-9][a-z0-9-]{0,79}$` | category + descendants; unknown → 404 `not-found` |
| `kind` | enum `standard`,`gift_box` | standard = single gifts (only `sold_separately`), gift_box = curated boxes |
| `boxEligible` | literal `true` | builder picker: `box_eligible` standard products (ignores `sold_separately`) |
| `brand` | repeated param (`brand=a&brand=b`), each slug rule, ≤ 20 values (more → 422, no silent truncation), de-duplicated and sorted | OR within the facet; unknown slugs match nothing (no error: shared links stay valid) |
| `priceMin`, `priceMax` | parsed from the string `^\d{1,13}$` (not `z.coerce.number()`), integers in qəpik, `0 … 1 000 000 000 000` (money cap); `priceMin ≤ priceMax` else 422 | `price_from_minor` within the inclusive range |
| `attr.<code>` | `<code>` matches `^[a-z0-9_]{1,40}$` and must be a facet of the effective config (unknown code → 422); ≤ 10 `attr.*` keys × ≤ 20 values each; values from the option codes | OR within, AND across facets |
| `inStock` | literal `true` | available > 0 |
| `sort` | allowlist `relevance`(search only), `newest`, `price`, `-price`, `position` | keyset on `(sort key, id)` |
| `limit`, `cursor` | `limit` parsed from `^\d{1,3}$`, 1–100 (default 24); cursor HMAC-signed (see below) | the cursor binds sort, locale and a hash of the normalised filter set; a cursor used with other filters → 422 `validation` |

Request-shape limits (all → 422 `validation`): a single-valued parameter (everything except `brand` and `attr.*`) given more than once; more than 64 query parameters; a query string longer than 2 KB. **Cursor handling:** a cursor longer than 512 base64url characters (or with other characters) is rejected before decoding; the MAC is verified with `timingSafeEqual` **before** `JSON.parse`; the MAC input is `v | scope | payload`, where `scope` is the route id, so a cursor cannot be replayed between admin and storefront or between `/search` and `/products`. On `/search` the filter hash also includes `q`, `kind`, `boxEligible`, `category`, the brand set, price bounds, `attr.*` and `inStock`.

Unknown query parameters are ignored (they still count toward the 64-parameter limit) and excluded from canonical URLs. All values reach SQL only as bound parameters (`brand_id = ANY($n)` after slug→id lookup); facet and sort keys come from allowlists, never from input.

Response: `{ items, nextCursor, facets?, appliedFilters }`. `facets` is returned only on the first page (no `cursor`): `[{ kind: "brand", display: "checkbox", values: [{ value: slug, label, count, selected }] }, { kind: "price", display: "range", min: Money, max: Money }]`. Counts are disjunctive: each facet's counts apply every other active filter but not its own; price bounds apply every filter except price. The base predicate (published, age-restriction visibility (§4), `sold_separately`/`boxEligible` rules, demo policy) applies to items, every facet count and the price bounds, and is never dropped by disjunctive counting. At most 50 brand values (by count, then name) plus all selected values. Items carry `id, slug, kind, name, brand {slug,name}|null, priceFrom, priceTo, compareAt, image, inStock, boxEligible, ageRestricted, defaultVariantId, variantCount, contentLocale`. `GET /search` returns the same facet shape.

**2.5 Indexes (DBA confirms with plans on a 5 000-product seed; target API p95 ≤ 300 ms, NFR-04).** `products (brand_id) WHERE brand_id IS NOT NULL` (also serves the RESTRICT check); `products (kind, price_from_minor, id) WHERE status = 'published'` (price sort/filter and keyset); existing `product_categories (category_id, product_id)`; `brands (slug)` unique. Facet counts are plain `GROUP BY` over the filtered set; no materialised counts at launch (revisit above 50 000 published products).

**2.6 Builder picker reuses the listing.** The builder picker calls `GET /products?boxEligible=true&inStock=true&category=…&brand=…&priceMin=…&priceMax=…`; **`GET /box-builder/items` is removed** (not yet implemented). `GET /categories?boxEligible=true` prunes the tree to categories that contain at least one published box-eligible product (with descendants). A product with `variantCount > 1` opens the variant chooser from `GET /products/{slug}`. `POST /box-builder/validate` stays the authority.

### 3. Single gifts vs gift boxes
Both are sellable, and both are already `Product` rows: `kind = standard` (single gifts) and `kind = gift_box` (curated boxes); custom boxes stay cart lines (`custom_box`). New `products.sold_separately boolean NOT NULL DEFAULT true` with `CHECK (sold_separately OR box_eligible)` and `kind = gift_box ⇒ sold_separately`: a standard product may be "box-only" (shown only in the builder). Navigation (labels and URLs are the designer's, MG-031): a **single-gifts** tab = the catalog listing `kind=standard` with the category tree and facets; **gift boxes** tab = `kind=gift_box`, listing **all** published boxes with cursor pagination (no hard-coded limit); **build your box** = builder. Both listings use the same endpoint and facet module.

### 4. Age-restricted categories (alcohol, tobacco)
- **Flags.** `categories.age_restricted boolean NOT NULL DEFAULT false` and `categories.restricted_sales_enabled boolean NOT NULL DEFAULT false`, `CHECK (age_restricted OR NOT restricted_sales_enabled)`. A category is effectively restricted if it or an ancestor is flagged; restricted sales are effectively enabled only if every flagged ancestor-or-self has `restricted_sales_enabled` **and** the store setting `catalog.age_restricted_sales_enabled` (global kill switch, default `false`) is on. A descendant cannot clear an inherited flag.
- **Products.** A product is age-restricted if **any** of its categories (primary or secondary) is effectively restricted; a curated gift box if any component is; a custom-box cart line if any child is. Computed at read through one DB view/function (DBA may denormalise if plans require); `order_lines.age_restricted` is snapshotted at placement. Sales of an item are enabled only if every effectively restricted category of the product, every restricted component of a gift box, and every restricted child of a custom box is enabled (AND), and the global switch is on. A missing or unreadable setting counts as off (fail closed).
- **Visibility.** While restricted sales are not enabled for an item, it is hidden everywhere on the storefront: listings, search, suggestions, discovery, builder, homepage collections, sitemap; detail → 404; add-to-cart → 404 `not-found`; existing cart lines show as unavailable and checkout returns `cart-changed`. `POST /box-builder/validate`, custom-box children in `POST /cart/lines`, and `PATCH /cart/lines/{lineId}` treat hidden restricted items as `not-found`. `POST /orders/{orderNumber}/payments` re-checks the effective sales flags for `requires_age_check` orders and refuses while they are off. Flag and switch changes revalidate the affected catalog cache tags. ADR-007 retrieval and any later RAG context apply the same visibility predicate. Default until Q-31 is answered: **all restricted categories disabled**.
- **Client gate (UX only, not a control).** On the first visit to a restricted category/product page or the first add of a restricted item, a modal asks to confirm 18+. "Yes" is remembered in `localStorage` for 30 days (no cookie: no server variance, nothing to cache-key); "No" returns to the home page. Restricted items show an "18+" badge. Pages stay server-rendered and cacheable; until Q-31 is answered, restricted detail pages are `noindex` and excluded from sitemaps.
- **Server attestation (the control).** `POST /checkout/orders` takes `ageAttestation: { confirmed: true, version: "<text version>" }`. When the cart contains any restricted line, a missing/false attestation → 422 `age-attestation-required`, for guests and signed-in customers alike, on every order. The version must equal the current constant (else 422 `validation`). Restriction status and sales flags are re-read inside the order transaction. The order stores `requires_age_check = true`, `age_attested_at`, `age_attestation_version` (`CHECK (NOT requires_age_check OR age_attested_at IS NOT NULL)` plus the pair CHECK `(age_attested_at IS NULL) = (age_attestation_version IS NULL)` — clarification 2026-12-09, MG-041: the version is always stored with the timestamp). No date of birth or ID data is collected at launch (data minimisation; revisit with Q-31). The attestation text (customer and recipient are 18+) is content reviewed with Q-31.
- **Delivery.** Admin order view and packing slip show "18+ — check ID at handover". For `requires_age_check` orders the `delivered` shipment transition requires `ageCheckConfirmed: true` (stored as `shipments.age_checked_at` + staff id; otherwise 422).
- **Admin.** Setting `age_restricted` = true needs `catalog.write`. Any write that makes an effectively restricted category, product or gift box not restricted needs `catalog.publish` + **step-up** (else 401 `two-factor-required`) and is audited with before/after effective restriction: clearing `age_restricted`, reparenting a category out of a restricted subtree, removing/replacing a product's restricted category assignment (primary included), removing the last restricted component from a curated gift box. Turning `restricted_sales_enabled` on needs `catalog.publish` + step-up; turning it off needs only `catalog.write` (fast stop). The global switch needs `settings.write` + step-up. All audited.

## Change lists

**Database administrator (schema.md / migrations)**
1. Migration seeding `locales('en', false, true)` (platform migrations are already applied: new migration, not an edit).
2. Cross-locale slug uniqueness per entity type for product, category and content-page translations, including the check against `slug_redirects` (mechanism is DBA's choice).
3. `brands` table (+ `is_demo`, `version`); `products.brand_id` FK `RESTRICT` + partial index; `brands` in the `is_demo` list and demo purge.
4. `products.sold_separately` + the two CHECKs (§3).
5. `category_facets.kind` CHECK adds `brand`; partial unique `(category_id, kind) WHERE kind <> 'attribute'` already covers it.
6. `categories.age_restricted`, `categories.restricted_sales_enabled` + CHECK; view/function for effective restriction of categories, products and gift boxes; store setting `catalog.age_restricted_sales_enabled` (default `false`).
7. `customers.preferred_locale` (→ `locales`, default `az`); `orders.locale` (→ `locales`, NOT NULL); `orders.requires_age_check`, `orders.age_attested_at`, `orders.age_attestation_version` + CHECKs; `order_lines.age_restricted`; `shipments.age_checked_at`, `shipments.age_checked_by_staff_id`.
8. Listing index `products (kind, price_from_minor, id) WHERE status='published'`; query-plan check of listing + disjunctive facet counts + `en` search (`en` ∪ `az` rows, `DISTINCT ON`) on a 5 000-product, 2-locale seed; `indexes.md` and `verify-restore.sql` updated (`en` rows checked only where present).

**Backend engineer**
1. `LOCALES` constant + `locale` query param (Zod enum) on storefront GETs; repositories read the requested locale with per-field `az` fallback and return `contentLocale` and `alternates`.
2. Slug resolution across locales with 301 to the canonical path per §1.3 (visibility checked before redirect, 404 for hidden entities on every slug; relative `Location` from route template + `LOCALES` prefix + re-validated DB slug; allowlisted query only; no reflected input).
3. Admin translatable schemas `{ az, en? }` with `en: null` = delete; "missing EN" filter on admin lists.
4. `normalizeSearchText(text, locale)` (`normalizeEn` + property tests), `buildSearchDocument(item, locale)`, `en` query path, `search:reindex` for all locales.
5. Brands module + `/admin/brands` CRUD; `brand` facet kind; effective facet config with inheritance and the `[brand, price]` default.
6. `GET /products` per §2.4: validation and request-shape limits (422 on repeated single-valued params, > 20 brands, unknown `attr` code, > 64 params, > 2 KB query), string-regex parsing of numbers, disjunctive counts under the base predicate, first-page-only facets, filter- and route-scoped HMAC cursor (length check, `timingSafeEqual` before `JSON.parse`); same facet module in `GET /search`; `GET /categories?boxEligible=true`; remove `/box-builder/items`.
7. `sold_separately` rules in listings and add-to-cart (box-only items cannot be added as single lines).
8. Age restriction service (effective flags with AND across all restricted sources and fail-closed reads; visibility filter in every storefront read, sitemap, builder incl. `/box-builder/validate`, cart line add/patch, discovery, ADR-007 retrieval; payment retry re-check for `requires_age_check` orders; cache-tag revalidation on flag/switch changes), checkout attestation (`age-attestation-required`), order snapshot fields, delivered-transition ID check. Admin authorisation per §4 Admin: `age_restricted` = true with `catalog.write`; any write that un-restricts a category, product or gift box (clear flag, reparent out of a restricted subtree, remove/replace a restricted category assignment, remove the last restricted gift-box component) with `catalog.publish` + step-up and audit of before/after effective restriction; `restricted_sales_enabled` on with `catalog.publish` + step-up, off with `catalog.write`.
9. `orders.locale`, `customers.preferred_locale`, per-locale email templates and links; per-locale sitemaps with `hreflang`.

**Frontend engineer**
1. next-intl ≥ 4.9.1 routing (`as-needed`, `localeDetection: false`, `alternateLinks: false`, localised `pathnames`; absolute canonical/`hreflang` URLs from `APP_ORIGIN` only), `[locale]` route segment, composition in `proxy.ts` with host gate and CSP; `<html lang>` from the constant.
2. `src/messages/en.json` + CI key-parity check; locale-aware `formatMoney`/date helpers.
3. Language switcher using `alternates`; `hreflang`/canonical/`noindex` metadata per §1.4; `lang="az"` on fallback text.
4. Facet sidebar: brand checkboxes with counts, price range (₼ display, qəpik in URL), URL-synchronised filters, first-page facets, cursor "load more".
5. Single-gifts and gift-box listings per the designer's IA; gift-box listing paginates all boxes.
6. Builder picker: category tree (`boxEligible=true`) + brand/price facets from `GET /products`; variant chooser.
7. Age gate modal (`localStorage`, 30 d), "18+" badge, checkout attestation checkbox (required when the cart has restricted lines; shows the versioned text), handling of `age-attestation-required`.
8. Admin: `AZ | EN` tabs with completeness badges and "missing EN" filter, brands CRUD, brand select on products, `sold_separately` toggle, category restriction controls (step-up prompt on any un-restricting change and on enabling sales; disabling sales is one click without step-up), step-up prompt on product category or gift-box composition edits that remove restriction, global switch in settings, "18+ check ID" on order/packing slip and the `ageCheckConfirmed` checkbox on the delivered transition.

## Consequences
- + English launches with safe fallback; existing `az` URLs unchanged; locale lives only in the path (no cookie- or header-dependent caching).
- + Brand and price filtering work in every category without per-category setup; the builder and listings share one tested query.
- + Restricted goods are off by default; enabling sales needs two deliberate, stepped-up, audited switches (category and global), removing a restriction is stepped-up and audited, and stopping sales per category is a fast, audited switch without step-up (the global switch always needs step-up); every restricted order carries a recorded attestation.
- − More write work per entity (two locales) and per-locale search documents; cross-locale slug uniqueness needs one custom DB mechanism.
- − Client gate is UX only; real age assurance depends on the attestation, the delivery ID check and the legal answer (Q-31).
- Follow-ups: requirements.md NFR-09 ("only `az` at launch") needs an update by its owner; seo-engineer confirms English segments, hreflang and the restricted-page indexation default; security-engineer verifies (facet validation, cursor binding, slug redirects, attestation); DECISIONS.md entry by Team Lead/Skills Engineer.

## Revisit when
A third locale is requested; published products exceed 50 000 or facet p95 exceeds 300 ms; Q-31 is answered (may require DOB/ID verification, sale hours or advertising limits); search evaluation shows English stemming would help.
