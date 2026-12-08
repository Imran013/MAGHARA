# Homepage (`/`)

Purpose: tell a buyer in one screen what MAĞARA is, and route them to discovery, boxes, or the catalog. Blocks are admin-editable (order, visibility, content); the structure below is the default block set. No fake counters or testimonials; blocks with no data are omitted.

## Breakpoints
Mobile 320-639 single column; tablet 640-1023 two-column where noted; desktop >=1024 grid max 1280 (hero 1440). Section gap `--mg-section-gap`.

## Blocks (default order)
1. **Hero** (dark surface, `data-surface="dark"`).
   - Desktop: 12-col grid. Left cols 1-7: H1 (4xl display, 2-3 lines, sentence case; copy from admin, default placeholder "Ona deyil, ona uyğun hədiyyə." REVIEW), one-sentence support text (md, max 46ch), primary button "Hədiyyə tap" and tertiary link "Qutulara bax". Right cols 8-12: arch image (3:4, tallest element, bleeds to the bottom edge of the hero; arch reveal motion once).
   - Tablet: headline above, arch image right at 40% width. Mobile: headline, text, buttons (full-width primary), then arch image below, cropped to max 60vh.
   - Image is the LCP element; explicit dimensions; `fetchpriority=high`.
2. **Gift discovery teaser** (light): heading "Kimə hədiyyə axtarırsınız?" with 3-5 recipient/occasion options from the first discovery step rendered as large text links (not cards) plus "Davam et" link into step 2. Data-driven; if discovery is not configured, block hidden.
3. **Categories** (light): arch crops in a staggered row (alternating vertical offset of 24px on desktop only). Counts 2/3/4 per row by breakpoint; more than 8 -> horizontal scroll-snap list on mobile with visible scrollbar affordance and a "Bütün kateqoriyalar" link. Each links to category.
4. **Featured gift boxes** (light): two large gift box cards (arch 3:4) plus a vertical list of further boxes (name, price, content count). Admin picks 3-8.
5. **Custom box band** (dark): left statement "Öz qutunu özün yığ." with 3-step explanation as an ordered list (it is a real sequence: ölçü seç, məhsulları əlavə et, kart yaz), right a static strata illustration of box layers (SVG, decorative, `aria-hidden`). CTA "Qutunu yarat".
6. **Product shelf** (light): admin-chosen collection ("Yeni gələnlər" etc.), 4 product cards desktop, 2 mobile, link "Hamısına bax".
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
