# MAĞARA — Requirements Specification

- Status: Draft for Team Lead acceptance (MG-012), 2026-12-08
- Source: [owner-brief.md](owner-brief.md) (verbatim brief). Business inputs still missing: [open-questions.md](open-questions.md). Delivery plan: [backlog.md](backlog.md). Architecture: [../architecture/overview.md](../architecture/overview.md).
- Rule: this document does not invent permanent business decisions. Where a business input is missing, the requirement is "configurable in admin" and the interim default lives in `open-questions.md`.

## 1. Business objectives

| ID | Objective | Measure (proposed; owner to confirm) |
|---|---|---|
| BO-1 | Sell gifts and gift boxes for men online in Azerbaijan, priced in AZN | Orders paid online end-to-end with a real provider after go-live |
| BO-2 | Help buyers (often partners, family, colleagues) find a fitting gift fast | Guided discovery reaches a result list in ≤ 4 steps; zero-result rate tracked |
| BO-3 | Differentiate with custom gift boxes | Custom box can be built, priced, ordered, and fulfilled |
| BO-4 | Let the business run the store without developers | Every catalog, discovery, delivery, promotion, content, and staff setting editable in admin |
| BO-5 | Premium, trustworthy brand experience | WCAG 2.2 AA, Core Web Vitals "good", no template look (design review) |
| BO-6 | Ready for a later AI search/RAG phase without rework | Structured product metadata + search interface seam (ADR-007) |

## 2. Actors and roles

| Actor | Description | Access |
|---|---|---|
| Guest | Anonymous visitor | Browse, search, discovery, cart, guest checkout (if enabled, Q-07), guest order lookup |
| Customer | Registered buyer | Guest rights + account, addresses, order history, tracking, saved custom boxes (later) |
| Staff user | Back-office user; separate account realm from customers | Admin panel per assigned role |
| Staff role | Named set of permissions, admin-defined | Seeded defaults: Owner, Manager, Catalog editor, Order operator, Support (Q-10) |
| Payment provider | External system | Calls the signed webhook endpoint only |
| System jobs | Background worker | Reservation expiry, emails, payment reconciliation, cleanup |

## 3. Functional requirements

Each FR maps to backlog epics (see `backlog.md` traceability table). "Configurable" means editable in admin without a deploy.

### 3.1 Storefront (brief §3)
- **FR-01 Homepage.** Sections rendered from admin-managed content blocks (hero, featured collections/boxes, category tiles, promo banner, text). No hardcoded merchandising.
- **FR-02 Catalogs.** Separate browsable listings for products and gift boxes; sorting (relevance, newest, price asc/desc); cursor/keyset pagination or "load more"; only `published` items with a visible price shown.
- **FR-03 Categories.** Category tree of configurable depth (UI optimised for 2 levels); a product may belong to several categories with one primary (for breadcrumbs/canonical URL). Tree, order, names, slugs configurable.
- **FR-04 Product detail.** Images, name, description, price (and compare-at price if a promotion applies), variant selection (e.g. size/colour) with per-variant price/stock, availability state, attributes, breadcrumbs, related items, add to cart.
- **FR-05 Gift box detail.** Curated box: contents list (component products), packaging, price, availability derived from components and packaging stock, add to cart.
- **FR-06 Guided discovery and filtering.** Admin defines an ordered sequence of discovery steps (e.g. recipient, occasion, interests, budget); each step maps to an attribute, category set, or price band; options and their order are configurable; results use the same filter engine as listing pages. Listing filters (facets) are configurable per category with counts.
- **FR-07 Custom gift box builder.** Customer selects a packaging option, adds eligible items within the packaging capacity, optionally adds a gift message (length-limited); server validates eligibility, capacity, stock and computes the price. The built box is one cart line with child items.
- **FR-08 Traditional search.** Keyword search over product and gift box names, descriptions, attributes, categories, SKUs; tolerant of Azerbaijani letters typed without diacritics (ə→e, ş→s, ç→c, ğ→g, ı→i, ö→o, ü→u) and small typos; suggestions while typing; zero-result page with alternatives. Database-backed; no AI.
- **FR-09 Cart.** Persistent cart for guests (cookie-bound) and customers (merged at login); quantity changes; line validation (price/stock re-checked server-side on every view and at checkout); promotion code entry.
- **FR-10 Checkout.** Contact, delivery address (AZ address format, `+994` phone), delivery method and (if configured) date/slot, payment method, order review, terms acceptance; idempotent order placement; totals computed only on the server.
- **FR-11 Online payment.** Redirect/hosted-page payment through a provider adapter; sandbox adapter until merchant credentials exist (Q-03); payment result confirmed only by a verified provider callback or status query, never by the browser redirect alone; no fabricated success.
- **FR-12 Delivery management.** Configurable delivery zones, methods (courier, pickup point), prices (flat per zone, free-over threshold), availability rules, and delivery statuses with timeline.
- **FR-13 Registration and authentication.** Email + password registration, login, logout, password reset by email, email verification; rate-limited; generic error messages (no account enumeration).
- **FR-14 Customer account.** Profile, saved addresses, password change, marketing consent toggle, account deletion request.
- **FR-15 Order history and tracking.** Customer order list and detail with payment and delivery status timeline; guest lookup by order number + email (or phone).
- **FR-16 Discounts and promotions.** Coupon codes and automatic promotions; types per Q-11 defaults (percentage/fixed off order, percentage/fixed off products or categories, free delivery); validity window, minimum order, usage limits (total/per customer); stacking rule configurable (default: one promotion per order).
- **FR-17 Informational and legal pages.** Admin-editable pages (About, Contact, Delivery, Payment, Returns, Terms of sale, Privacy policy, Cookie notice). Legal text is owner-supplied (Q-01, Q-05, Q-13); placeholders are clearly marked and block go-live.
- **FR-18 Notifications.** Transactional emails (Azerbaijani): verification, password reset, order received, payment confirmed/failed, shipped, delivered, cancelled/refunded.

### 3.2 Administration panel (brief §6)
- **FR-A01 Products:** create/edit/publish/unpublish/archive; images (upload, order, alt text); prices; variants with SKU, price, compare-at price, weight; attributes; categories; SEO fields; draft preview.
- **FR-A02 Categories:** tree CRUD, ordering (drag or explicit position), slugs, images, SEO fields, publish state.
- **FR-A03 Attributes:** typed attributes (single-select, multi-select, number with unit, boolean, text), option lists and order, flags: filterable, discovery-usable, shown on PDP.
- **FR-A04 Gift boxes and packaging:** curated boxes (components + quantities, packaging, own price); packaging options (capacity, price, stock, images); builder eligibility rules.
- **FR-A05 Discovery filters:** ordered steps, option order, per-category facet configuration, preview.
- **FR-A06 Inventory:** stock per SKU (products and packaging); adjustments with reason (audited); low-stock threshold and list; reserved vs available.
- **FR-A07 Customers:** search, view profile, addresses, orders; disable account; no password visibility; export limited to permitted roles.
- **FR-A08 Orders:** list with filters, detail, status transitions per the state machine, internal notes, cancel, manual refund record.
- **FR-A09 Payment statuses:** payment attempts and provider events per order (read), manual reconciliation trigger, refund initiation when the adapter supports it.
- **FR-A10 Delivery statuses:** set delivery status, courier note/tracking reference, timeline visible to customer.
- **FR-A11 Promotions:** CRUD promotions and coupon codes, schedule, limits, usage report.
- **FR-A12 Content:** homepage blocks, info/legal pages (Markdown, no raw HTML), navigation/footer links, store contact settings.
- **FR-A13 Staff and permissions:** staff users (invite, disable, reset 2FA), roles = sets of code-defined permissions; at least one Owner always remains.
- **FR-A14 Analytics:** computed from real orders/payments/stock: revenue, paid orders, AOV, by day/week/month, top products/boxes/categories, promotion usage, low stock, order status funnel. Empty states when there is no data. No fabricated numbers.
- **FR-A15 Security:** staff login with mandatory TOTP 2FA, RBAC on every admin endpoint, append-only audit log of all admin mutations and security events, audit log viewer.
- **FR-A16 Store settings:** guest checkout toggle, reservation timeout, tax display settings, order number prefix, contact info, low-stock threshold — each with defaults from `open-questions.md`.

## 4. Non-functional requirements

| ID | Area | Requirement |
|---|---|---|
| NFR-01 | Security | OWASP ASVS 5.0 Level 2 for auth, session, access control, input validation; OWASP Top 10:2025 clean in review. Server-side authority for price, stock, discount, payment, order state, authorization. CSP with nonces, HSTS, secure cookies, CSRF defence (SameSite + Origin check), rate limits on auth/checkout/search. Threat model by `security-engineer` before M1 implementation. |
| NFR-02 | Privacy | Minimal personal data; no PII in logs; documented retention (Q-15); account deletion = anonymisation that preserves order records required for accounting. Compliance with Azerbaijani personal-data law confirmed by the owner's legal adviser (Q-14). |
| NFR-03 | Accessibility | WCAG 2.2 AA on storefront and admin; automated axe checks in CI with zero serious/critical violations; manual keyboard and screen-reader pass per milestone. |
| NFR-04 | Performance | Storefront p75 (mobile, 4G profile): LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1; initial JS for storefront routes ≤ 170 KB gzip; images responsive AVIF/WebP. API p95 ≤ 300 ms for catalog reads and ≤ 800 ms for checkout at launch load (≤ 20 req/s). Lighthouse CI budgets enforce lab equivalents (Q-17 to confirm). |
| NFR-05 | SEO | Server-rendered HTML for all public pages; unique titles/descriptions; canonical URLs; ASCII slugs transliterated from Azerbaijani; `sitemap.xml`, `robots.txt`; JSON-LD `Product`, `Offer`, `BreadcrumbList`, `Organization`; internal search and filtered URLs `noindex` except curated landing pages; admin `noindex` and disallowed. |
| NFR-06 | Availability | Target 99.5 % monthly for the storefront on a single host (proposal, Q-16). Graceful degradation: payment provider outage → checkout shows retry message, orders stay `pending_payment`. |
| NFR-07 | Backup and recovery | Proposal: RPO ≤ 1 h (hourly logical dumps + daily retained 30 days, off-host copy), RTO ≤ 4 h; restore drill documented and executed before go-live and monthly. Media files backed up daily. |
| NFR-08 | Data integrity | Constraints in the database (FKs, checks, unique keys); money as integer qəpik; order lines snapshot prices and names; stock never negative; all multi-row business operations transactional; version-controlled migrations. |
| NFR-09 | Localization | `az` (default, unprefixed URLs) and `en` (`/en/...`) at launch (ADR-022 §1); all UI strings in message catalogs; translatable content stored locale-keyed so further locales (e.g. `ru`) can be added without schema redesign; `en` content is optional: per-field `az` fallback, and an `en` page without an `en` row is `noindex,follow` with canonical → `az` (ADR-022 §1.4); search normalisation per locale via `normalizeSearchText(text, locale)`, with Azerbaijani collation/case rules (İ/i, I/ı) in `az` and `ə→e`/`ı→i` folding in `en` (ADR-022 §1.6); timezone `Asia/Baku`; `az` money `1.234,50 ₼` (dot grouping, comma decimals, NBSP before ₼, always two decimals), `az` dates `12 dekabr 2026` (short `dd.MM.yyyy` in admin tables only), time `14:30` (24h), per `docs/design/brand.md` §9 (MG-044); `en` formats from the shared formatters in `src/server/shared` (`₼49.90`, `12 December 2026`). |
| NFR-10 | Money | Currency fixed to AZN at launch; amounts in integer minor units; rounding half-up per line; discount allocation per line documented and tested. |
| NFR-11 | Observability | Structured JSON logs with request id; health endpoints; error logging with stack traces server-side only; admin-visible job failures. |
| NFR-12 | Maintainability | TypeScript strict; module boundaries enforced by lint; ≥ 80 % line coverage on `src/server/**` domain logic; documented API contract generated from code schemas. |
| NFR-13 | Browser support | Last 2 versions of Chrome, Edge, Firefox, Safari (macOS/iOS), Samsung Internet; viewport 320 px and up. |
| NFR-14 | Cost | Free/open-source software only; no paid service or deployment without owner approval. |
| NFR-15 | Test data | Seed data is synthetic and labelled demo (`[DEMO]` prefix in names, `is_demo` flag); seed never runs in production. |

## 5. Scope

In scope (this phase): everything in §3 and §4, Docker-based deployment artefacts, CI, documentation, backup/restore procedures.

Out of scope until explicitly authorised by the owner: AI search, RAG, embeddings, vector search, LLM features, AI recommendations or chat. Also out of scope for launch unless the owner asks: multi-currency, multi-language content, marketplace/sellers, mobile apps, loyalty points, gift cards, product reviews, SMS login, live chat, ERP/accounting integration, fiscal receipt integration (pending Q-12).

The architecture keeps a documented seam for the AI phase (ADR-007, `overview.md` §9).

## 6. Constraints
- Development on macOS with Node 26 + npm; Claude Code OS sandbox (limited network allowlist, local binding off by default, Docker run by the owner). See `../architecture/deployment-strategy.md` §8 for the sandbox change request.
- No paid infrastructure or services without approval; payment provider sandbox only until merchant details arrive.

## 7. Dependencies (external inputs)
Payment provider contract and credentials (Q-03); legal texts and entity details (Q-01, Q-13); delivery zones/prices (Q-04); hosting decision and budget (Q-16); SMTP/email sender (Q-18); domain name and DNS (Q-19); real catalog content and photography (Q-02); CI hosting (GitHub repository, Q-20).

## 8. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Payment provider choice delayed | Cannot accept real payments | Adapter interface + sandbox; provider adapter is an isolated task once chosen |
| Fiscal/tax obligations unknown (VAT, e-kassa) | Legal exposure at launch | Q-12/Q-06 flagged as go-live blockers; tax settings configurable |
| Personal data law obligations (hosting location) | Hosting choice may change | Q-14 before hosting decision; deployment is provider-neutral Docker |
| Sandbox limits block runtime verification | QA cannot run browser/E2E tests locally | Sandbox change request (deployment-strategy §8); in-process tests where possible; CI as authoritative runner |
| Stock overselling under concurrency | Customer and ops damage | Atomic conditional stock updates + reservation; concurrency tests on real PostgreSQL in CI |
| Custom auth implementation flaws | Account takeover | Security threat model first, ASVS checklist, security-engineer verification of M1 |
| Catalog content not ready | Launch delay | Demo seed for development; content import task before go-live |
| Single-host deployment | Downtime during host failure | Documented restore procedure, off-host backups, RTO 4 h |
