# Customer and admin journeys

> Visual wording here (light surface, arch, breve) is superseded by revision 2: see `brand.md` and `cave-geometry.md`.

Notation: S = screen/state, A = user action, F = system feedback. Page specs are in `pages/`. Copy is a proposal pending native review.

## 1. Browse by category
1. Home or header menu -> category listing (`pages/listing.md`).
2. Narrow with filters (drawer on mobile, left rail on desktop); sort; result count announced.
3. Open product card -> product detail. Back returns to the same scroll position and filter state (state lives in the URL).
Edge: zero results -> empty state with "Filtrləri təmizlə" and nearest categories. One result -> still a grid, no auto-redirect.

## 2. Guided gift discovery (admin-configurable steps)
1. Entry points: header "Hədiyyə tap", homepage block, empty-search fallback.
2. Steps (default demo, all admin-defined): kimə (recipient), münasibət (occasion), büdcə (budget), maraqlar (interests). One question per screen, 3-6 option tiles, "Keç" (skip) if the step allows, progress "Addım 2 / 4", back button preserves answers.
3. Result: short curated list (products and boxes), chips showing the chosen answers (removable), "Cavabları dəyiş".
4. Fewer than 3 matches: show the matches plus "Meyarları genişləndir" (auto-relaxing the least important step, labelled so the user sees what changed).
Redundant entry: answers persist in session; returning to a step shows the prior choice (WCAG 3.3.7).

## 3. Search
1. Header search field (desktop) / search sheet (mobile). Type -> suggestions after 2 characters (products, categories) with keyboard navigation.
2. Enter -> results page with the same filters and sort as listing, plus "Nəticələr: {n}" and the query echoed.
3. No result: show the query, spelling hints (generic), popular categories, link to guided discovery.
Traditional database-backed search only; no AI in this phase.

## 4. Product / gift box detail
Product: gallery -> title, price, stock and delivery estimate -> variant selector (if any) -> quantity -> "Səbətə at" -> description, specs, "Hansı qutuların tərkibindədir" (boxes containing it) -> related.
Gift box: arched closed-box image + open contents view -> contents list with each item's name/photo/quantity -> price and savings vs separate items (only if computed from data) -> optional personal card message and wrapping options (if enabled) -> "Səbətə at".
Out of stock: button becomes disabled "Stokda yoxdur" plus "Mənə xəbər ver" (only if the notify feature exists; otherwise omit).

## 5. Custom gift box builder
1. Choose box size/type (admin-configured boxes with capacity and price).
2. Add items by category tabs; each item shows price and "fits" state; capacity meter updates ("3 / 5 yer").
3. Layer view (strata) shows contents; remove/reorder via buttons.
4. Optional: card message, wrapping.
5. Review: itemised price (items + box + extras), "Səbətə at". Server revalidates price and stock; if something became unavailable, the item is flagged in the builder and cart with a clear message.
Mobile: stage on top (sticky, collapsible), picker below; summary bar fixed at bottom with total and CTA.
Errors: over capacity (blocked, explained), item out of stock, session restored after reload (draft kept locally).

## 6. Cart
Line items (image, name, variant, qty stepper, line price, remove), promo code field, subtotal/discount/delivery estimate/total, "Sifarişi rəsmiləşdir". Stock or price changes since adding are shown inline per line before checkout. Empty state with links to Hədiyyə tap and Hədiyyələr. Mini-cart drawer on desktop mirrors this.

## 7. Checkout (guest or signed in)
Single page on desktop with accordion steps, stepped on mobile. Steps are a true sequence, so numbered:
1. Əlaqə (contact): e-mail, phone; offer "Daxil ol" or continue as guest; optional account creation after payment.
2. Çatdırılma (delivery): address (saved addresses for signed-in users), delivery method and date/slot (from admin config), recipient differs from buyer toggle ("Hədiyyə kimə?" with recipient name/phone, "Qiymət göstərilməsin" option on the packing slip), optional card message.
3. Ödəniş (payment): method list from config; summary; promo code; place order.
4. Payment sandbox states (no fake success; sandbox clearly labelled "Test rejimi" in a persistent banner while the provider is a sandbox):
   - processing: button loading, page locked, "Ödəniş yoxlanılır…" live region
   - redirect/3-D Secure return: neutral loading page
   - success -> confirmation page with order number
   - failed/declined -> returns to payment step with the reason (generic if unknown) and "Yenidən cəhd et" / choose another method; cart and entered data kept
   - cancelled by user -> same as failed with neutral wording
   - pending/unknown -> confirmation page in "Ödəniş təsdiqi gözlənilir" state; order tracked; e-mail follows
   - timeout/network error -> "Nəticə məlum deyil" with instruction not to pay again and a link to order status
5. Duplicate-submit protection: button disabled after click; server idempotency.
Errors: inline per field plus an error summary at top focused on submit failure.

## 8. Account, orders, tracking
Register (e-mail, password, name; optional phone) -> verification message state -> account. Sign in with e-mail/password; "Şifrəni unutdum" flow with generic response wording (no account enumeration). Account: overview (last order, addresses), orders list (status chips), order detail with timeline: Qəbul edildi, Hazırlanır, Çatdırılmaya verildi, Çatdırıldı (statuses from admin enum; cancelled/returned as terminal variants), addresses CRUD, profile, password change. Guest tracking: order number + e-mail or phone.

## 9. Admin core flows
1. Sign in (+ optional 2FA state), session timeout warning with "Sessiyanı uzat" (WCAG 2.2.1).
2. Create product: Məhsullar -> "Yeni məhsul" -> sections (Əsas, Şəkillər, Qiymət və variantlar, Atributlar, Stok, SEO) -> Save draft / Publish; unsaved-change guard; validation summary.
3. Reorder discovery steps and options: list with drag handle plus Up/Down buttons; changes are staged and applied with "Yadda saxla"; preview link opens the storefront flow.
4. Process an order: orders list filtered by status -> detail -> change delivery status (allowed transitions only) -> confirmation dialog for irreversible actions (cancel, refund) -> audit entry shown in the side timeline.
5. Create promotion: type (percentage, fixed, free delivery), scope, dates, usage limits, preview of the affected items, activate.
6. Edit homepage: block list (reorder, show/hide), per-block editor, preview, publish.
7. Manage a role: permission matrix, save, affected-user count shown before saving.
8. Read the audit log: filter by user/action/date, open entry for before/after diff.
