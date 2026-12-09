# Search (`/axtaris?q=`)

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

Traditional database-backed search only (AI search is a later, owner-authorised phase). Keep the result-card and filter patterns identical to the listing so the later AI layer can reuse them.

## Entry
- Desktop header: inline field (min 280px, expands to 480px on focus) with combobox suggestions panel (up to 5 products with thumbnail, up to 3 categories). Keyboard: Down/Up move, Enter opens, Esc closes, typing refines. Announce "{n} təklif" politely.
- Mobile: search icon opens a full-screen sheet (dialog) with autofocused field, recent searches (local only, "Təmizlə"), popular categories.
- Submit with Enter or the "Axtar" button.

## Results page
- H1: `"{q}" üçün nəticələr` ; count "{n} nəticə". Same toolbar, filters, sort, grid, pagination as `listing.md`; sort adds "Uyğunluq" (default).
- Mixed result types are separated by headings: Məhsullar, Hədiyyə qutuları (if any), Kateqoriyalar (as text links at top, max 5).
- Query is echoed and editable in the field. Matching terms are not highlighted (keeps markup simple).

## States
- Empty query submit: field error "Axtarış üçün söz daxil edin." focus stays.
- No results: "“{q}” üçün nəticə tapılmadı." + suggestions: yazılışı yoxlayın, daha qısa söz yazın, + buttons "Hədiyyə tap" and links to top categories.
- Loading: skeletons. Error: alert with retry.
- Very long query: truncated in display with full text in `title`-free `aria-label`; input maxlength 100.

## A11y/SEO
`noindex`. `role="search"` landmark on the form. Combobox follows ARIA 1.2 pattern. Query text must be output-escaped (security-engineer to confirm).
