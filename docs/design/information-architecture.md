# Information architecture

URL rules: lowercase ASCII Latin slugs; Azerbaijani letters transliterated with the map ə→e, ı→i, ö→o, ü→u, ş→s, ç→c, ğ→g; words separated by hyphens; no trailing slash; category and product slugs are admin-editable and unique, with 301 redirects kept when a slug changes. Filters and sort live in query parameters. Slugs below are defaults for fixed pages; catalog slugs are data.

## 1. Storefront sitemap

| Page | URL | Indexable | Notes |
|---|---|---|---|
| Homepage | `/` | yes | admin-editable blocks |
| Catalog (all) | `/kataloq` | yes | |
| Category / subcategory | `/kataloq/{kateqoriya}` , `/kataloq/{kateqoriya}/{alt-kateqoriya}` | yes | depth is data-driven (max 3 recommended) |
| Gift boxes listing | `/hediyye-qutulari` | yes | |
| Gift box detail | `/hediyye-qutulari/{slug}` | yes | |
| Product detail | `/mehsul/{slug}` | yes | |
| Guided gift discovery | `/hediyye-tap` | yes (landing); result states by query not indexed | steps configured in admin |
| Custom box builder | `/oz-qutunu-yarat` | yes | |
| Search results | `/axtaris?q=` | noindex | |
| Cart | `/sebet` | noindex | |
| Checkout | `/sifaris` (steps as `/sifaris/catdirilma`, `/sifaris/odenis`) | noindex | |
| Order confirmation | `/sifaris/tesdiq/{orderNo}` | noindex | |
| Sign in / register / reset | `/daxil-ol`, `/qeydiyyat`, `/sifreni-berpa-et` | noindex | |
| Account | `/hesab` (overview), `/hesab/sifarisler`, `/hesab/sifarisler/{orderNo}`, `/hesab/unvanlar`, `/hesab/profil`, `/hesab/sifre` | noindex | |
| Order tracking (guest) | `/sifaris-izle` | noindex | order no. + e-mail/phone |
| Info pages | `/haqqimizda`, `/elaqe`, `/catdirilma`, `/odenis`, `/qaytarma-ve-deyisme`, `/tez-tez-verilen-suallar` | yes | content editable in admin |
| Legal | `/mexfilik-siyaseti`, `/istifade-sertleri`, `/kuki-siyaseti` | yes | placeholders until owner supplies text |
| 404 / 500 | n/a | noindex | |

Sitemap/hreflang: single `az` for now; slugs structured so `/ru/...` or `/en/...` prefixes can be added later. SEO structure (headings, canonical for filtered URLs, structured data) to be confirmed by `seo-engineer`.

## 2. Global navigation

Header (dark surface). Left: wordmark. Primary links (order fixed): Kataloq (opens mega panel of categories, data-driven), Hədiyyə qutuları, Hədiyyə tap, Öz qutunu yarat. Right: Axtar (icon + field), Hesabım, Səbət (count).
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

Admin nav: left rail on ≥1024 grouped as Satış (Dashboard, Sifarişlər, Müştərilər, Kampaniyalar), Kataloq (Məhsullar, Kateqoriyalar, Atributlar, Hədiyyə tap, Qutular, Stok), Sayt (Kontent), Sistem (İstifadəçilər, Audit, Ayarlar). Items hidden when the user lacks permission (server still enforces). Admin UI strings: Azerbaijani initially.

## 4. Content model notes for design
- Category tree: unlimited siblings; names up to 40 characters; images optional (arch crop falls back to placeholder).
- Filters (listing): attribute-driven; types: checkbox list, range (price), single choice, color/swatch. Counts displayed per option. Collapsed after 5 options with "Daha çox".
- Guided discovery steps: ordered list; each step = question + option set (optionally with image) + skip allowed flag. 2-7 steps supported; results page shows matched products and boxes plus "relax a filter" suggestions.
