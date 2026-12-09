# Information architecture

> Visual wording here (light surface, arch, breve) is superseded by revision 2: see `brand.md` and `cave-geometry.md`.

URL rules: lowercase ASCII Latin slugs; Azerbaijani letters transliterated with the map ə→e, ı→i, ö→o, ü→u, ş→s, ç→c, ğ→g; words separated by hyphens; no trailing slash; category and product slugs are admin-editable and unique, with 301 redirects kept when a slug changes. Filters and sort live in query parameters. Slugs below are defaults for fixed pages; catalog slugs are data.

## 1. Storefront sitemap

Locales (ADR-022 §1): `az` is the default and has no prefix; `en` lives under `/en/` with English fixed segments. Paths below are `az` | `en`. Catalog slugs (categories, products, boxes) are data, per locale. `seo-engineer` confirms final English segments.

| Page | az URL | en URL | Indexable | Notes |
|---|---|---|---|---|
| Homepage | `/` | `/en` | yes | admin-editable blocks |
| Hədiyyələr (single gifts listing, MG-031) | `/kataloq` | `/en/catalog` | yes | label in nav is "Hədiyyələr" / "Single gifts"; filters: category tree, brand, price |
| Gift category / subcategory | `/kataloq/{kateqoriya}`, `/kataloq/{kateqoriya}/{alt-kateqoriya}` | `/en/catalog/{category}`, `/en/catalog/{category}/{subcategory}` | yes | depth is data-driven (max 3 recommended; ADR allows 4) |
| Hədiyyə qutuları (all boxes listing) | `/hediyye-qutulari` | `/en/gift-boxes` | yes | lists all published boxes, cursor pagination |
| Gift box detail | `/hediyye-qutulari/{slug}` | `/en/gift-boxes/{slug}` | yes | |
| Product detail | `/mehsul/{slug}` | `/en/product/{slug}` | yes | |
| Guided gift discovery | `/hediyye-tap` | `/en/find-a-gift` | yes (landing); result states by query not indexed | steps configured in admin |
| Custom box builder | `/oz-qutunu-yarat` | `/en/build-your-box` | yes | category tabs + brand and price filters |
| Search results | `/axtaris?q=` | `/en/search?q=` | noindex | |
| Cart | `/sebet` | `/en/cart` | noindex | |
| Checkout | `/sifaris` (steps `/sifaris/catdirilma`, `/sifaris/odenis`) | `/en/checkout` (`/en/checkout/delivery`, `/en/checkout/payment`) | noindex | |
| Order confirmation | `/sifaris/tesdiq/{orderNo}` | `/en/checkout/confirmation/{orderNo}` | noindex | |
| Sign in / register / reset | `/daxil-ol`, `/qeydiyyat`, `/sifreni-berpa-et` | `/en/sign-in`, `/en/register`, `/en/reset-password` | noindex | |
| Account | `/hesab` (+ `/sifarisler`, `/sifarisler/{orderNo}`, `/unvanlar`, `/profil`, `/sifre`) | `/en/account` (+ `/orders`, `/orders/{orderNo}`, `/addresses`, `/profile`, `/password`) | noindex | |
| Order tracking (guest) | `/sifaris-izle` | `/en/track-order` | noindex | order no. + e-mail/phone |
| Info pages | `/haqqimizda`, `/elaqe`, `/catdirilma`, `/odenis`, `/qaytarma-ve-deyisme`, `/tez-tez-verilen-suallar` | `/en/about`, `/en/contact`, `/en/delivery`, `/en/payment`, `/en/returns-and-exchanges`, `/en/faq` | yes | content editable in admin |
| Legal | `/mexfilik-siyaseti`, `/istifade-sertleri`, `/kuki-siyaseti` | `/en/privacy-policy`, `/en/terms-of-use`, `/en/cookie-policy` | yes | placeholders until owner supplies text |
| 404 / 500 | n/a | n/a | noindex | unknown prefix such as `/ru/...` is a normal 404 |

### Language switcher (AZ | EN)
- In the header (right of search) and in the mobile drawer; two text links "AZ" and "EN" with `lang` and `hreflang` attributes; the current one has `aria-current="true"`. Min target 44px on touch.
- It links to the other locale's canonical URL of the same page (provided by the page's `alternates`), never a textual path rewrite. Query params that are allowlisted filters carry over; others are dropped.
- No automatic redirect from browser language and no stored preference: the URL alone decides the language.
- When the page has no English content: the `en` page shows the Azerbaijani text (fallback parts marked `lang="az"`), is `noindex`, and the switcher from `az` still points to it; hreflang pairs exist only when both languages have content.
- Admin stays Azerbaijani-only.

### Age-restricted categories (ADR-022 §4)
- Restricted categories (alcohol, tobacco) are hidden everywhere on the storefront (nav, listings, search, builder tabs, home blocks) while restricted sales are off, which is the default. Detail URLs return 404. Do not render empty tabs or placeholder tiles for them.
- When enabled: items carry an "18+" badge; the first visit to a restricted category/product or first add shows a modal "Are you 18 or older?" (Yes / No). Yes is remembered 30 days in `localStorage`; No returns to the home page. Modal follows the dialog rules in `components.md` (focus trap, Esc does not count as Yes, focus returns to trigger). Checkout adds a required attestation checkbox when the cart contains a restricted line.

Sitemap/hreflang: `az` and `en` (`x-default` is `az`), separate `sitemap-az.xml` and `sitemap-en.xml`. SEO structure (headings, canonical for filtered URLs, structured data) to be confirmed by `seo-engineer`.

## 2. Global navigation

Header (dark surface). Left: wordmark. Primary links (order fixed, MG-031): Hədiyyə qutuları, Hədiyyələr (single gifts; opens mega panel of categories, data-driven), Qutunu yarat, Hədiyyə tap. Right: AZ | EN switcher, Axtar (icon + field), Hesabım, Səbət (count). English labels: Gift boxes, Single gifts, Build your box, Find the right gift.
- Mobile (<1024): wordmark, search icon, cart icon, menu button; menu opens a full-height drawer with accordion categories; "Hədiyyə tap" appears as a primary entry at the top of the drawer.
- Desktop: category panel lists up to 8 top-level categories in columns with their subcategories; if more than 8, show 8 plus "Bütün kateqoriyalar".
- Sticky header height 64px (80px at ≥1024), hides on scroll down and shows on scroll up only on mobile; focus never obscured (scroll-margin-top = header height + 16px).

Footer (dark): columns Kömək (Çatdırılma, Ödəniş, Qaytarma və dəyişmə, Tez-tez verilən suallar, Sifarişi izlə), Şirkət (Haqqımızda, Əlaqə), Hüquqi (Məxfilik siyasəti, İstifadə şərtləri, Kuki siyasəti), contact block (`[[phone]]`, `[[email]]`, `[[address]]`). Help links keep the same relative order on every page (WCAG 3.2.6).

Breadcrumbs on category, product, gift box, info pages. Account has a left nav on desktop, a top segmented list on mobile.

## 3. Admin sitemap (`/admin`, noindex, separate shell)

| Area | URL | Permission key |
|---|---|---|
| Dashboard | `/admin` | analytics.view |
| Products | `/admin/mehsullar`, `/new`, `/{id}` | products.* |
| Categories | `/admin/kateqoriyalar` | catalog.* |
| Attributes | `/admin/atributlar` | catalog.* |
| Gift discovery filters | `/admin/hediyye-tap` | discovery.* |
| Gift boxes and packaging | `/admin/qutular`, `/admin/qablasdirma` | boxes.* |
| Inventory | `/admin/stok` | inventory.* |
| Orders | `/admin/sifarisler`, `/{id}` | orders.* |
| Customers | `/admin/musteriler`, `/{id}` | customers.* |
| Promotions | `/admin/kampaniyalar` | promotions.* |
| Content (homepage, pages) | `/admin/kontent` | content.* |
| Users and roles | `/admin/istifadeciler`, `/admin/rollar` | users.* |
| Audit log | `/admin/audit` | audit.view |
| Settings (delivery, payments, store info) | `/admin/ayarlar` | settings.* |
| Account (own profile, 2FA) | `/admin/profil` | any |

Admin nav: left rail on ≥1024 grouped as Satış (Dashboard, Sifarişlər, Müştərilər, Kampaniyalar), Məhsul idarəsi (Məhsullar, Brendlər, Kateqoriyalar, Atributlar, Hədiyyə tap, Qutular, Stok), Sayt (Kontent), Sistem (İstifadəçilər, Audit, Ayarlar). Items hidden when the user lacks permission (server still enforces). Admin UI strings: Azerbaijani initially.

## 4. Content model notes for design
- Category tree: unlimited siblings; names up to 40 characters; images optional (arch crop falls back to placeholder).
- Filters (listing): attribute-driven; types: checkbox list, range (price), single choice, color/swatch. Counts displayed per option. Collapsed after 5 options with "Daha çox".
- Guided discovery steps: ordered list; each step = question + option set (optionally with image) + skip allowed flag. 2-7 steps supported; results page shows matched products and boxes plus "relax a filter" suggestions.
