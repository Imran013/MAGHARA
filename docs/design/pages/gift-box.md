# Gift box detail (`/hediyye-qutulari/{slug}`)

A ready-made box is an object the buyer must trust without holding it. Show it closed, then open, then itemised.

## Layout
- Desktop: left cols 1-6 cave window (steep pentagon 4:5 with rings and pointer parallax, closed box; lid nudges on hover, the Bağlı/Açıq toggle is the real control) with a secondary "open box" image toggle (two buttons "Bağlı" / "Açıq", radio group, 140ms cross-fade); right cols 7-12 buy panel (sticky). Mobile: arch image full width (max 70vh), toggle under it, buy panel below, sticky bottom bar after scroll.
- Section "Qutunun tərkibi" (H2): list of included items, each row: thumbnail 64px, name (link to product), quantity "× 2", item price muted. Row count variable (2-12); beyond 8 collapses with "Hamısını göstər". Total of separate items vs box price shown ("Ayrı-ayrı: 120,00 ₼ · Qutu: 99,00 ₼") only when computed from data and the box is cheaper.
- Section "Qablaşdırma": box type, dimensions, material (from data).

## Buy panel
Name, price, stock (box availability = min of component availability, computed server-side; text states which item limits it when out of stock), delivery estimate, optional add-ons (admin-configured): "Hədiyyə kartı" textarea (max 200 chars with counter, label "Kart mətni (könüllü)"), "Hədiyyə bükməsi" checkbox with price, "Qiymət göstərilməsin" checkbox. Add-on prices update the total in a live region. Primary "Səbətə at".
Secondary link: "Bu qutunu dəyişdir" -> opens builder prefilled when the box is flagged customisable (admin flag).

## States
Item unavailable: row shows "Stokda yoxdur" and the box CTA is disabled with explanation; if substitution allowed by admin, show "Əvəz olunacaq: {product}" only if configured. Loading skeleton; missing open-view image -> toggle hidden.

## A11y
Toggle is a radio group; images alt describe closed/open states; list is `ul`; counters and totals in `aria-live="polite"`. JSON-LD Product with `hasPart` optional (seo-engineer).
