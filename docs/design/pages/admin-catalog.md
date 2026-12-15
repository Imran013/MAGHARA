# Admin: catalog (products, categories, attributes, discovery filters)

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

> For categories, brands and attributes the authority is `../admin-catalog.md` (MG-113, matches the real API contracts: no colour type, merge, category images or visibility toggle). This page remains the sketch for products and discovery.

All use the list and editor patterns from `admin-patterns.md`.

## Products (`/admin/mehsullar`)
List columns: Şəkil+Ad, SKU, Kateqoriya, Qiymət, Stok, Status. Filters: kateqoriya, status, stok vəziyyəti (Stokda yoxdur, Az qalıb). Bulk: dərc et, arxivə at, kateqoriya dəyiş.
Editor sections:
1. **Əsas**: Ad (required), Slug (auto from name, editable, uniqueness check), Qısa təsvir, Təsvir (rich text limited: p, ul, strong, h3), Kateqoriyalar (multi-select tree, primary category radio).
2. **Şəkillər**: upload (multi), reorder with grip + Up/Down, first = main, required alt text per image (publish blocked without), crop preview 4:5 and arch 3:4 shown for gift-box-enabled images.
3. **Qiymət və variantlar**: base price (AZN, 2 decimals), old price (optional, for "Endirim"), variants table (option attributes chosen from attributes list; each combination row: SKU, price override, stock, active). "Variantları yarat" generates combinations from selected attribute values; rows removable.
4. **Atributlar**: attribute value pickers for filterable attributes (they feed storefront filters and discovery).
5. **Stok**: track stock toggle, quantity (when no variants), low-stock threshold.
6. **SEO**: title, description, slug preview, snippet preview (read-only).
Side panel: Status, "Görünür" toggle, created/updated, "Dəyişiklik tarixçəsi".

## Categories (`/admin/kateqoriyalar`)
Tree view (not a table): indented list with expand/collapse, each row: name, product count, visibility toggle, row menu. Reorder siblings by Up/Down buttons and drag (button alternative required); "Altına yeni" adds a child; moving to another parent via "Köçür" dialog (tree picker) because dragging across levels is error-prone. Editor in right drawer (>=1024) or full page (below): Ad, Slug, Üst kateqoriya, Şəkil (arch crop), Təsvir, SEO, Görünür. Delete rules: category with products/children cannot be deleted; dialog explains and offers "Məhsulları köçür". Tree depth >3 warning (advisory).

## Attributes (`/admin/atributlar`)
List: Ad, Tip (Mətn seçimi, Rəng, Rəqəm aralığı, Bəli/Xeyr), Filtrdə istifadə (Bəli/Xeyr), dəyər sayı. Editor: name, type, values list (add, rename, reorder, merge duplicates, delete with usage count), swatch hex for colour type (colour name always required for accessibility), unit for numeric. Changing type with data present is blocked with explanation.

## Gift discovery filters and sequence (`/admin/hediyye-tap`)
Purpose: configure the guided flow (step order, options, mapping to attributes).
- Left (cols 1-5): **Steps list** (sortable: grip, Up/Down), each row: step title, option count, "Keçilə bilər" flag, status. "Yeni addım". Reordering is staged; banner "Sıralama dəyişdirildi, saxlanılmayıb" until "Yadda saxla".
- Right (cols 6-12): **Step editor**: Sual (required), Köməkçi mətn, Seçim tipi (Tək / Çox), Keçilə bilər, Əlaqəli atribut (select from attributes; options can be imported from attribute values), **Options list** (label, optional image, mapped attribute value(s)/price range/category, sortable, active toggle).
- Validation: at least 2 active options per step, at least 1 active step to publish, warnings for options mapping to zero products (count shown "0 məhsul").
- "Önbaxış" opens storefront flow in a new tab in preview mode. Version note: changes apply on "Dərc et".
- Tablet: stacked (steps list then editor); mobile: read-only with message.
Same ordering pattern applies to listing filter groups: section "Hədiyyə filtrləri" on the Attributes page lets admins order filter groups and set per-category overrides.
