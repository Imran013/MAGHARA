# Admin: gift boxes, packaging, inventory

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

## Gift boxes (`/admin/qutular`)
List: Şəkil+Ad, Tip (Hazır / Yığıla bilən), Qiymət, Məhsul sayı, Stok (computed), Status.
Editor (ready-made box):
1. **Əsas**: Ad, Slug, Təsvir, Şəkillər (closed arch 3:4 required, open top-down required for publish, extra optional) with alt text.
2. **Tərkib**: searchable product picker (variant-aware) + composition table (product, variant, quantity stepper, item price, remove, Up/Down). Computed read-only: "Ayrı-ayrı qiymət" and "Qutu qiyməti" input; warning if the box price exceeds the separate total.
3. **Qablaşdırma**: select a packaging option (box type), add-ons (card, wrapping) enabling toggles with prices.
4. **Stok**: computed availability = min over components (displayed with limiting item); no manual number.
5. **SEO**, visibility.
Editor (builder-enabled box type) is managed in Packaging.

## Packaging (`/admin/qablasdirma`)
List of box types used by the custom builder and ready-made boxes: Ad, Ölçülər, Tutum ("yer"), Qiymət, Aktiv, Minimum məhsul sayı. Editor: name, dimensions, capacity units, price, image, min/max items, **eligible categories/products** (tree checkboxes; "hamısı" option), **item sizes** are product-level field "Yer ölçüsü" (default 1) edited here in a bulk table. Add-ons list (Kart, Bükmə, others): name, price, active, max text length. Deactivating a type used by existing boxes shows affected count and requires confirm.

## Inventory (`/admin/stok`)
Table by variant/SKU: Şəkil+Ad, SKU, Mövcud, Rezerv (in unpaid/pending orders), Satışa hazır (computed), Hədd, Status chip (Stokda var / Az qalıb / Yoxdur). Filters: low stock, out of stock, category. Inline quantity edit (cell becomes number input, Enter saves, Esc cancels) plus dialog "Stoku düzəlt" requiring a reason (Qəbul, Sayım, Zədə, Digər) and optional note; each change creates a stock movement shown in "Hərəkət tarixçəsi" drawer (date, user, delta, reason, order ref). Bulk import/export CSV only if backend provides. Rule: values never go below 0; error "Stok mənfi ola bilməz."
Mobile: stacked rows with "Düzəlt" button (stock edits are a supported mobile task).
