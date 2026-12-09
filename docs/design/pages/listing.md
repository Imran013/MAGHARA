# Hədiyyələr listing and Hədiyyə qutuları listing (az `/kataloq`, `/kataloq/{...}`, `/hediyye-qutulari`; en `/en/catalog`, `/en/catalog/{...}`, `/en/gift-boxes`)

MG-031: "Hədiyyələr" lists single gifts (category tree + brand and price filters); "Hədiyyə qutuları" lists all boxes with the same filter module. Visual reference: `mockups/listing.html`, `mockups/boxes.html`. The word "Kataloq" is not used in navigation.

Purpose: scan many products fast, narrow by admin-configured filters, with state in the URL.

## Layout
- Header region (light): breadcrumb, H1 (category name, 2xl), optional intro (max 2 lines, serif), subcategory links as a horizontal wrapped list of text links (not cards); count of subcategories is variable, wraps to multiple lines, collapses behind "Daha çox" after 8.
- Toolbar: result count ("{n} məhsul"), sort select ("Sırala": Tövsiyə olunan, Qiymət artan, Qiymət azalan, Ən yeni), filter button on mobile/tablet, view toggle not provided.
- Desktop >=1024: left filter rail 264px sticky (top = header + 16px, internal scroll), grid 3 columns (4 at >=1280 when rail present). Tablet 640-1023: filters in drawer from the left, grid 3 columns (2 at 640-767). Mobile: 2 columns, 12px gap; filters in a bottom sheet with sticky "Nəticələri göstər ({n})" and "Təmizlə".
- Grid is uniform for products. Optional admin-placed editorial tile (one every 12 items max) spans 2 columns on desktop, none on mobile.
- Active filter chips row above the grid (removable, "Hamısını təmizlə").
- Pagination: numbered on desktop; on mobile "Daha çox göstər" (appends 24, keeps focus on first new item, URL updates `?page=`). 24 items per page.

## Filters (admin-configured, variable)
Groups render from data in admin-defined order. Types: checkbox list with counts, price range (two inputs + slider), swatch list (colour name always as text/`aria-label`), single-choice radio. Groups collapsed beyond the first 3 on mobile. Options with 0 results are disabled and moved last, not hidden. Applying a filter updates results without full reload; focus stays on the control; result count announced via `aria-live="polite"`.

## States
- Loading: 8 skeleton cards, grid does not shift.
- Empty: "Bu filtrlərə uyğun məhsul tapılmadı." + "Filtrləri təmizlə" button + 3 popular categories.
- Error: inline alert "Məhsulları yükləmək mümkün olmadı." + "Yenidən cəhd et".
- Single product / hundreds: unchanged layout.

## SEO
Canonical to the unfiltered category; filtered/sorted/paged URLs `noindex,follow` except page>1 handled by `seo-engineer`. Heading order H1 then product names as links (no H-level per card required; cards use `li`).

## Copy
"Filtrlər", "Sırala", "Qiymət", "Daha çox", "Daha az", "Stokda var", "Az qalıb: {n} ədəd", "Stokda yoxdur", "Endirim".
