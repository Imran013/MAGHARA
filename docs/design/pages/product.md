# Product detail (`/mehsul/{slug}`)

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

## Layout
- Desktop >=1024: 12-col. Gallery cols 1-7 (main image 4:5 plus vertical thumbnail strip on the left, 64px thumbs), buy panel cols 8-12 sticky (top = header + 24px). Below: description and specs full width in a 62ch column plus a specs table.
- Tablet 640-1023: gallery full width (main image max-height 70vh), buy panel below, two-column specs.
- Mobile: gallery as horizontal scroll-snap with counter "2 / 6" and thumbnails hidden; buy panel below; sticky bottom bar (price + "Səbətə at") appears after the in-page button leaves the viewport.

## Buy panel (order)
1. Breadcrumb (above gallery, full width).
2. H1 name (2xl). Short attribute line (muted).
3. Price (lg 600, tabular); sale: new price, struck old price, text "Endirim".
4. Stock and delivery line: "Stokda var" / "Az qalıb: {n} ədəd" / "Stokda yoxdur" plus "Çatdırılma: təxmini {date}" (from delivery config; `[[estimate rule]]` placeholder).
5. Variant selectors (admin attributes): option buttons as radio group (size, colour name, material); unavailable combinations disabled with reason text on focus; selected = 2px coal border + check; price and stock update with `aria-live`.
6. Quantity stepper (min 1, max stock or admin limit).
7. Primary "Səbətə at" (full width of panel). On success: label "Əlavə olundu", toast "Səbətə əlavə olundu" with link "Səbətə bax".
8. Secondary links: "Çatdırılma və qaytarma" (opens dialog or info page).
9. Disclosure list: Təsvir, Xüsusiyyətlər, Qulluq (if provided). First open on desktop, all closed on mobile except Təsvir.

## Below the fold
- "Bu məhsul aşağıdakı qutularda var" (gift boxes containing it) as gift box cards.
- "Oxşar məhsullar" shelf (4 cards, 2 on mobile). Hidden when empty.

## States
Out of stock: price shown, button replaced by disabled "Stokda yoxdur"; no fake urgency messages. Draft/archived product: 404 for the public. Missing image: placeholder arch outline. Loading: skeleton gallery with fixed ratio. Error adding to cart (stock changed): inline error under button "Bu məhsuldan yalnız {n} ədəd qalıb." and quantity adjusted.

## SEO/A11y
Structured data Product/Offer (price, AZN, availability) from real data via `seo-engineer`. Gallery thumbnails are buttons with alt; zoom dialog traps focus; `h2` for each disclosure section; image `sizes` set; no layout shift on variant change (reserve price height).
