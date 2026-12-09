# MAĞARA — Open Business Questions and Interim Defaults

- Status: open (MG-012, 2026-12-08). The Team Lead asks the owner; answers are recorded as owner decisions (DECISIONS.md / requirements.md) and the row is marked `answered`.
- Rule: every default below is **interim, reversible, and changeable in admin (or by config) without code changes**, unless marked "config" (environment variable) or "content". None is a permanent business decision.
- **Go-live blocker** = the site must not take real orders until answered.

| ID | Question for the owner | Interim default the team builds with | Where it lives | Blocker |
|---|---|---|---|---|
| Q-01 | Legal entity name, VÖEN (tax ID), registered address, phone, email, working hours shown on the site and in emails | Placeholder `[DEMO]` values in Store settings; footer and Contact page render them | Admin → Settings | Go-live |
| Q-02 | Category tree, product attributes, real product list, photos, descriptions | Demo seed (clearly `[DEMO]`) with a 2-level sample tree; real content imported later via admin | Admin → Catalog | Go-live |
| Q-03 | Payment provider (e.g. a local bank gateway or aggregator), merchant contract, credentials, supported methods (cards, Apple/Google Pay, installments) | `sandbox` adapter only; production startup refuses `sandbox` unless `PAYMENTS_ALLOW_SANDBOX=true` (staging) | config + Admin → Settings → Payments | Go-live |
| Q-04 | Delivery: methods (courier, pickup), zones (Baku, Absheron, regions), prices, free-delivery threshold, lead times, delivery dates/slots, courier partner | One method "Kuryer" with a single zone "Bakı" priced `0.00 ₼` marked `[DEMO]`; pickup disabled; no time slots | Admin → Delivery | Go-live |
| Q-05 | Returns and exchange policy; who pays return delivery; refund timelines | Returns page placeholder; admin can record manual refunds; no self-service returns | Content + Admin → Orders | Go-live |
| Q-06 | VAT registration status; are prices VAT-inclusive; must receipts/invoices show VAT | Prices entered and shown as final (gross) prices; tax line hidden; `tax_rate` setting = none | Admin → Settings → Tax | Go-live |
| Q-07 | Allow guest checkout? | Enabled (toggle) | Admin → Settings | No |
| Q-08 | When is stock reserved and for how long | Reserved at order placement; released if payment not confirmed within 30 min | Admin → Settings | No |
| Q-09 | Guided discovery steps and their order (e.g. recipient → occasion → interests → budget) and option lists | Demo flow with 4 sample steps marked `[DEMO]`; fully editable | Admin → Discovery | Go-live (content) |
| Q-10 | Staff roles and who gets which permissions | Seeded roles Owner, Manager, Catalog editor, Order operator, Support (see `api-contracts.md` §4); roles editable | Admin → Staff | No |
| Q-11 | Discount types needed; can promotions stack | Supported: % or fixed off order; % or fixed off products/categories; free delivery; coupon or automatic; one promotion per order (best automatic, replaced by an entered coupon if larger) | Admin → Promotions | No |
| Q-12 | Fiscal receipt (e-kassa / online cash register) obligations for online card sales and for cash on delivery | Not integrated; flagged for legal confirmation | — | Go-live (legal) |
| Q-13 | Terms of sale, privacy policy, cookie notice texts | Placeholder pages clearly marked "draft – not legal text" | Content | Go-live |
| Q-14 | Personal-data law obligations (consent wording, data location/hosting country, registration with the regulator) | Collect minimum data; explicit consent checkbox for marketing only; hosting not chosen | — | Go-live (legal) |
| Q-15 | Data retention (orders, accounts, logs) | Orders kept indefinitely (accounting); inactive guest carts 30 days; sessions 30 days; app logs 30 days; deleted accounts anonymised | config | No |
| Q-16 | Hosting provider, budget, region; availability target | Not deployed. Plan: single Linux VPS with Docker Compose (≥ 2 vCPU, 4 GB RAM, 80 GB SSD); target 99.5 %; nothing purchased without approval | deployment-strategy.md | Go-live |
| Q-17 | SEO/performance targets beyond defaults; target keywords; analytics tool (e.g. privacy-friendly vs Google Analytics) and cookie consent | NFR-04/NFR-05 targets; no third-party analytics or tracking scripts; therefore no cookie banner beyond essential-cookie notice | requirements.md | No |
| Q-18 | Email sender: domain, SMTP service (free tier or existing mailbox), "from" address | Dev: emails written to local files; prod: SMTP adapter configured by env vars | config | Go-live |
| Q-19 | Domain name and DNS access | `localhost` / placeholder | config | Go-live |
| Q-20 | Git hosting and CI (GitHub private repository + GitHub Actions free tier?) | Workflows written for GitHub Actions; run locally until a remote exists | repo | No (blocks CI runs) |
| Q-21 | Offer cash on delivery (common locally)? Card on delivery? | Payment method `cash_on_delivery` implemented but disabled | Admin → Settings → Payments | No |
| Q-22 | Customer login identifier: email only, or phone + SMS OTP (paid SMS provider) | Email + password; phone collected for delivery only | — | No |
| Q-23 | Gift message, gift wrapping, greeting card: offered? priced? | Gift message (max 300 chars) free; wrapping = packaging options with own price | Admin → Packaging | No |
| Q-24 | Custom box rules: which products are eligible, capacity units (item count vs size), minimum items, box price model | Eligibility flag per product; capacity in item slots per packaging; min 1 item; price = packaging price + item prices | Admin → Packaging | No |
| Q-25 | Can customers cancel orders themselves (before shipment)? | No self-service cancellation; staff cancels on request | Admin → Settings (toggle off) | No |
| Q-26 | Minimum order amount; maximum quantity per line | None; max 20 per line (anti-abuse, configurable) | Admin → Settings | No |
| Q-27 | Marketing emails/newsletter at launch? | Consent captured only; no newsletter sending | — | No |
| Q-28 | Order number format | `MG-` + year + 6-digit sequence (e.g. `MG-2026-000123`); prefix configurable | Admin → Settings | No |
| Q-29 | Compare-at ("old") prices: legal/marketing rules for showing strikethrough prices | Shown only when admin sets a compare-at price higher than the price | Admin → Products | No |
| Q-30 | Invoices / PDF receipts for customers | Order confirmation email + order page only | — | No |
| Q-31 | **Legal (owner to obtain qualified Azerbaijani legal advice; the team gives no legal advice):** may MAĞARA sell and deliver alcohol and tobacco (cigars) online in Azerbaijan? Which licences are needed (retail, alcohol, tobacco), are online sale, delivery and courier hand-over allowed, what age-verification method is required (self-attestation, date of birth, ID check at hand-over), are there sale-hour, advertising, promotion/discount, display or gift-to-third-party restrictions, and may restricted products be shown (without sale) before licences exist? | Categories may be created and flagged `ageRestricted`; global switch `catalog.age_restricted_sales_enabled` **off** and every restricted category's sales **off**, so these items are hidden from the storefront; when enabled: 18+ modal, checkout attestation recorded on the order, ID check at hand-over, restricted pages `noindex`; no DOB/ID data stored (ADR-022 §4) | Admin → Settings + Admin → Catalog → Categories | Go-live for restricted sales only (enabling the switch requires a written owner answer) |
| Q-32 | English version: who translates the UI strings and the catalog/CMS content, and must every product, box and page have English text at go-live? English page segments (`/en/catalog`, …) acceptable? Are English legal texts needed? | Team writes English UI strings (`en.json`, owner review); content `en` translations entered in admin by the owner; untranslated items fall back to Azerbaijani on `/en` pages with `noindex` (ADR-022 §1.4); legal pages in `en` are placeholders | Content + Admin (AZ/EN tabs) | No (fallback is safe); English legal texts follow Q-13 |
| Q-33 | Brand list per category, and are some products sold **only inside boxes** (not as single gifts)? | Brands entered in admin (Q-02 demo seed includes `[DEMO]` brands); every standard product is sold separately unless admin unticks `soldSeparately` (box-only items must be box-eligible) | Admin → Catalog → Brands / Products | No |

## Answered
_None yet._
