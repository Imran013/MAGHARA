# Component inventory

All components consume `tokens.css`. States: default, hover, focus-visible, active, disabled, loading, error, empty where relevant. Focus ring: 3px `--mg-focus`, offset 2px, never removed. Storefront target size 44px; admin 36px (never below 24px). Naming prefix `mg-`. Markup is native-first (button, a, input, dialog, details).

## Actions
**Button** (variants: primary ember, secondary ink, tertiary text). Height 48px (storefront), 36px (admin, `--sm`). Padding 0 24px, radius 2px, label `base`/600, sentence case, no arrow glyphs.
- primary: bg action-bg, text action-text; hover action-bg-hover (dark surface: label turns coal); active: translateY(1px); disabled: 40% opacity, `aria-disabled`, no hover; loading: label replaced by spinner (static ring segment, 1s rotation, stops under reduced motion with text "Gözləyin…") width locked, `aria-busy="true"`.
- secondary: ink fill; tertiary: underlined text, 2px underline offset 3px, hover thickens to 2px.
- icon button: 44x44 hit area, requires `aria-label`.
**Link**: underlined in prose with accent-text; nav links no underline until hover/current (`aria-current="page"` shows a 2px bottom rule).

## Form controls
Label above, always visible (no placeholder-as-label); help text below in muted; error text below with icon, `aria-describedby`, `aria-invalid="true"`. Input: 48px, bg bg-raised, 1px border-control, radius 2px, text 16px; focus: ring plus border coal; error: border error 2px plus message; disabled: muted bg, `disabled`. Required fields marked "(məcburi)" text, not asterisk alone; optional marked "(könüllü)". Autocomplete attributes set (email, tel, given-name, family-name, street-address, address-level2, postal-code).
- Select (native `<select>` styled), Textarea (counter when limited), Checkbox/Radio (24px box, 1.5px border-control, checked fill ink with check; label hit area 44px), Switch (role=switch, 44x24, on = ink, label text states state), Quantity stepper (− input +, 44px buttons, min/max from stock, announces new value), Password field (show/hide toggle button, paste allowed), Promo code field (input + secondary button "Tətbiq et"; success/error message below), Search field (combobox pattern with listbox suggestions; `aria-activedescendant`), File/image upload (drop zone plus "Şəkil seç" button, preview list, per-file error, reorder buttons; admin).
- Range slider for price: two number inputs plus a slider; the inputs are the accessible source of truth.

## Navigation
Header, mega panel (disclosure button, not hover-only; Esc closes), mobile drawer (dialog, focus trap, close returns focus), breadcrumb (`nav aria-label="Naviqasiya yolu"`), pagination (numbered with Əvvəlki/Növbəti; "Daha çox göstər" button variant for mobile listing; URL reflects page), tabs (APG tabs pattern), stepper (checkout; `ol`, current `aria-current="step"`), skip link ("Əsas məzmuna keç", first focusable, visible on focus), footer.

## Content display
**Product card**: arch is NOT used on product cards. Image 4:5 radius 2px; second image on hover/focus-within (desktop only, not the sole way to see it); name (lg 600, max 2 lines), short attribute line (muted, sm), price (tabular numerals; sale: new price plus struck old price plus text "Endirim"), stock chip only when low/out. Whole card is one link (name is the link text, stretched pseudo-element); wishlist/quick-add controls, if present, sit above it with own labels. Loading: skeleton with fixed ratio. No shadow, no card background: hairline on bottom only when in a list.
**Gift box card**: arch crop 3:4, name, "{n} məhsul" count, price; wider (spans 2 columns on desktop in mixed grids).
**Category entry** (homepage): arch crop with name overlaid on a coal bar below; variable counts (grid reflows 2/3/4 per row; last row left aligned).
**Badge/chip**: 28px high, radius 2px, text sm 500. Variants neutral (outline), ember (Endirim, Yeni only when admin-flagged), status chips (see below) always include text.
**Status chip** (orders/payment/delivery/stock): text label + 8px square marker in the status colour (not colour-only). Mapping: neutral gray = pending, ink = in progress, success green = completed, warning amber = needs attention, error ember = failed/cancelled.
**Price**: `49,90 ₼`; ranges "49,90 – 89,90 ₼"; free "Pulsuz".
**Gallery**: main image + thumbnails (buttons with `aria-current`), zoom opens a dialog; swipe on touch; no autoplay; each image has alt.
**Accordion** (`details`/button pattern), **Tooltip** (only supplementary; never essential info; focus and hover triggered, dismissible), **Table** (admin), **Timeline** (order tracking: vertical, `ol`, status text, date), **Empty state** (heading, one sentence, one action; centred only when it is the sole content), **Skeleton**.

## Feedback
**Toast**: bottom-left (desktop) / above bottom bar (mobile), `role="status"` (errors `role="alert"`), 6s auto-dismiss unless it has an action, close button, max 3 stacked.
**Inline alert**: icon + title + body; variants info, success, warning, error; the sandbox payment banner is a warning-variant alert pinned under the header ("Test rejimi: real ödəniş aparılmır").
**Dialog**: native `<dialog>`; title, content, actions right-aligned (primary last); radius 8px; scrim `--mg-overlay`; Esc closes unless destructive-in-progress; focus returns to trigger. Destructive confirm names the object ("“Qara dəri kisə” məhsulunu silmək istəyirsiniz?") and uses a button labelled with the action ("Sil"), not "Bəli".
**Drawer**: dialog from right (mini-cart, filters on mobile from bottom as a sheet with sticky "Nəticələri göstər ({n})" button).
**Progress**: determinate bar 4px for uploads; step progress for discovery ("Addım 2 / 4", text plus bar).
**Loading page-level**: skeletons; no spinners over content longer than 300ms without text.

## Domain components
**Filter group**: heading button (expand/collapse), option list (checkbox with count, `sm`), "Daha çox" after 5, clear-group link; active filters shown as removable chips above results (each chip a button "Sil: {label}").
**Discovery option tile**: radio/checkbox semantics in a `fieldset` (legend = question); 120-160px tiles, optional image, selected state = 2px coal border plus check icon plus filled ink corner (not colour-only).
**Box builder pieces**: capacity meter (`role="meter"`, text "3 / 5 yer"), layer list (strata: hairline 1px between layers, 2px under the box base), item row with move up/down and remove buttons.
**Address form block**, **Delivery slot picker** (radio group of dates and windows, disabled slots explained), **Payment method list** (radio cards, label + logo (alt empty) + short text), **Order summary** (sticky on desktop, collapsible on mobile).
**Rich text/prose**: serif `md`, 62ch, headings in display, lists with 8px item gap, links accent-text underlined.

## Admin components
**Shell**: left rail 256px (collapsible to 64px icons with tooltips), top bar with search-in-admin? (omit unless built), user menu; content max 1440.
**Data table**: sticky header, sortable columns (button in `th`, `aria-sort`), row selection checkbox, bulk action bar (appears with count), column visibility menu (optional), density 44px rows (36px compact), pagination footer with page-size select, row actions menu (button "Əməliyyatlar", labelled with row name), loading skeleton rows, empty ("Heç nə tapılmadı" with clear filters), error row with retry. Below 768px the table becomes a stacked list (label/value pairs) for read; edit actions remain.
**Filter bar**: search, status select, date range, "Təmizlə"; filters reflected in URL.
**Form layout**: two-column on ≥1024 (content left, sticky side panel with status, save, history), single column below; sticky bottom action bar on mobile (Yadda saxla / Ləğv et); unsaved-changes prompt.
**Sortable list**: rows with grip button (aria-label "Yerini dəyiş: {name}"), Up/Down buttons, announces "Mövqe 2 / 6"; save staged.
**Metric tile** (real data only): value, label, comparison period with computed delta; "Məlumat yoxdur" when no data; never placeholder numbers. Chart: bar/line with data table alternative toggle, axis labels, colour not sole encoding (see `dataviz` rules: ink + ember, patterns for series >2).
**Permission matrix**: table of checkboxes (rows = areas, columns = actions) with row/column "select all"; role description; changed cells flagged until saved.
**Diff viewer** (audit): before/after key-value rows, changed values marked with text "dəyişdi".
**Media manager**: grid with upload, alt text field required before publish, reorder.

## Cross-component a11y rules
- Every interactive state change reachable by keyboard; Tab order follows visual order; no positive tabindex.
- Errors: summary at top with links to fields, focus moved there on failed submit; messages not colour-only.
- Live regions: result counts, cart changes, builder capacity, toasts.
- Contrast pairs only from brand.md §3.
- Pointer: no hover-only functionality; drag always has a button alternative; 24px minimum target spacing satisfied by 44px storefront targets.
