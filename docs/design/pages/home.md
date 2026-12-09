# Homepage (`/`)

Purpose: tell a buyer in one screen what MAĞARA is, and route them to discovery, boxes, or the catalog. Blocks are admin-editable (order, visibility, content); the structure below is the default block set. No fake counters or testimonials; blocks with no data are omitted.

## Breakpoints
Mobile 320-639 single column; tablet 640-1023 two-column where noted; desktop >=1024 grid max 1280 (hero 1440). Section gap `--mg-section-gap`.

## Blocks (default order)
All sections are dark (revision 2). Hero uses `data-surface="deep"`; the custom-box band uses `data-surface="ember"`; the rest sit on the base surface. Section H2s are red display type (`2xl`).
1. **Hero** (deep).
   - Desktop: 12-col grid. Left cols 1-7: H1 in red display type (4xl, up to 116px, 3 lines; copy from admin, default placeholder "Ona deyil, ona uyğun hədiyyə." REVIEW), support text (md, max 46ch), primary button "Hədiyyə tap", tertiary link "Qutulara bax". Right cols 8-12: cave window (steep pentagon, 4:5, bottom-aligned) inside three concentric pentagon rings; opens once on load, three-layer pointer parallax (`cave-geometry.md`, `motion.md`).
   - Tablet and mobile: headline, text, buttons (full-width primary), then the cave window below, max 60vh.
   - Image is the LCP element; explicit dimensions; `fetchpriority=high`.
2. **Gift discovery teaser** (light): heading "Kimə hədiyyə axtarırsınız?" with 3-5 recipient/occasion options from the first discovery step rendered as large text links (not cards) plus "Davam et" link into step 2. Data-driven; if discovery is not configured, block hidden.
3. **Categories**: `mid` cave windows in a staggered row (alternating vertical offset of 24px on desktop only). Counts 2/3/4 per row by breakpoint; more than 8 -> horizontal scroll-snap list on mobile with visible scrollbar affordance and a "Bütün kateqoriyalar" link. Each links to category.
4. **Featured gift boxes**: two large gift box cards (`mid` window, lid-lift reveal) plus a vertical list of further boxes (name, price, content count). Admin picks 3-8.
5. **Custom box band** (ember panel, headings bone, primary button bone fill; strata drawn inside a pentagon): left statement "Öz qutunu özün yığ." with 3-step explanation as an ordered list (it is a real sequence: ölçü seç, məhsulları əlavə et, kart yaz), right a static strata illustration of box layers (SVG, decorative, `aria-hidden`). CTA "Qutunu yarat".
6. **Product shelf** (product cards with hover reveals: open / frames): admin-chosen collection ("Yeni gələnlər" etc.), 4 product cards desktop, 2 mobile, link "Hamısına bax".
7. **Delivery and trust facts** (light, one row): up to 4 admin-written facts (delivery area, packaging, payment, returns). Rendered as text with a short bold lead. Must be real policy text; hidden until the owner provides them.
8. **Editorial/content block** (optional, admin): image + text, alternating.
9. Footer (dark).

## States
Loading: skeletons for shelves; hero text is static content. Error (data fetch fails for a block): that block is omitted silently, page remains usable. Empty catalog: hero plus a single message "Məhsullar tezliklə əlavə olunacaq." with contact link.

## Copy (key strings, proposal)
- Hero primary: "Hədiyyə tap" · secondary: "Qutulara bax"
- Categories heading: "Kateqoriyalar"
- Boxes heading: "Hazır hədiyyə qutuları"
- Custom box: "Öz qutunu özün yığ" / "Qutunu yarat"
- Shelf link: "Hamısına bax"

## A11y/SEO
One H1 (hero). Sections have H2. Arch image alt describes the picture or `alt=""` if decorative. Carousels: none auto-advancing. Title tag and meta description editable in admin content.
