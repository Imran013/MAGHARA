# Custom box builder (S4.4, MG-158)

Route `/oz-qutunu-yarat` (en `/en/build-your-box`), deep surface (`data-surface="deep"`) stage per `brand.md` section 3. Tokens: `tokens.css`. Components: `components.md` (stepper, filter panel, quantity stepper, capacity meter, dialog, empty state, toast). Contracts: `src/contracts/box-builder.ts`. Proposed files under `src/components/storefront/box-builder/`: `BoxBuilder.tsx` (client root, state), `PackagingStep.tsx`, `ItemsStep.tsx`, `ItemPicker.tsx`, `VariantDialog.tsx`, `MessageStep.tsx`, `ReviewStep.tsx`, `BuilderSummary.tsx`, `CapacityMeter.tsx`, `StepNav.tsx`; page `src/app/(storefront)/oz-qutunu-yarat/page.tsx`. All copy is a proposal for a native Azerbaijani editor and lives in i18n files.

## 1. Flow and shell
Four steps in an `ol` stepper (`aria-label="Addımlar"`, current `aria-current="step"`, text "Addım 2 / 4: Məhsullar" plus 4px bar): 1 Qutu, 2 Məhsullar, 3 Mesaj, 4 Yoxlama. Completed steps are buttons (go back freely); later steps are not reachable until the previous is valid (step 2 needs packaging; 3 needs at least one item; 4 always from 3).
- Desktop (>= 80rem): two columns. Left: step content. Right (sticky, 24rem): `BuilderSummary` with strata box (pentagon window, `cave-geometry.md` preset `mid`, one hairline layer per item, 2px under the base), capacity meter, price. Back/Next bar under step content.
- Below 80rem and at 375px: single column; summary collapses to a sticky bottom bar (capacity "3 / 5 yer" and total price, 56px) that opens the full summary as a bottom sheet (dialog, focus trap, Esc closes, focus returns to the bar button "Qutunu göstər"). Bottom bar never covers the focused field (scroll-padding-bottom 80px). Back/Next sit above it; one primary button per step.
- H1 (red display, 3xl) once: "Öz qutunuzu yaradın". Each step has an H2 (2xl) that receives focus on step change.
- Focus order per step: skip link, header, stepper, H2 (tabindex -1, receives focus on change), step content, Back/Next, summary. Tab order equals visual order; the sticky bar is last in the DOM.
Acceptance: all four steps operable by keyboard only; H2 focused after each Next/Back/stepper click and the polite live region says "Addım 3 / 4: Mesaj"; at 375px no horizontal scroll, targets >= 44px; at 200% zoom and 320px content reflows.

## 2. State and persistence
Decision: `sessionStorage` key `mg.box-builder.v1` holds `{packagingId, items:[{variantId, quantity}], giftMessage, step}`; the URL carries only `?step=` (1-4) and, in step 2, picker filters (`category`, `brand`, `priceMin`, `priceMax`, `page`) so filtered views are shareable and back-button friendly. Reason: a box is a draft with a message and many lines; encoding it in the URL leaks personal gift text into history/logs and overflows length limits, while sessionStorage survives reload and dies with the tab. No server draft until the cart (M5). The `step` query is clamped to the highest valid step on load. Storage is read after mount (no hydration mismatch; skeleton until read), schema-validated (invalid or stale data is dropped silently, then re-validated against the server). Never store prices.
- "Yenidən başla" (tertiary, step 4 and summary): confirm dialog "Qutudakı bütün seçimlər silinsin?" with buttons "Sil" and "Ləğv et".
Acceptance: reload on any step restores selection; filters survive back/forward; copied URL on another tab opens step 1 with the filters applied but no draft; stale variant ids are removed with the notice in section 8.

## 3. Step 1: choose packaging (`PackagingStep`)
Data: `GET /api/v1/box-builder/packaging?locale=`. Radio group in a `fieldset` (legend "Qutunu seçin"), tiles 4:5 pentagon window, name, "{n} yer" capacity, price (`49,90 ₼`), optional description (sm, muted). Selected tile = 2px bone border + check icon + filled corner (not colour only). Two images allowed: first shown, second on hover/focus as `frames` reveal; reveal is enhancement only.
- Arrow keys move between radios (native radio group); Space selects; selection does not advance automatically. "Davam et" enabled only after selection.
- `available=false` tiles: not selectable, `aria-disabled`, chip "Stokda yoxdur" (text + marker), reason in text under the name. Show them last. If `availableUnits` <= 3 on an available tile, chip "Son {n} ədəd".
- Changing packaging after items exist: if new capacity < current used slots the change is allowed, items stay, and step 2 shows the over-capacity error (section 6); no silent removal.
- Loading: 3 skeleton tiles, `aria-busy`, text "Qutular yüklənir…". Empty (items=[] ): empty state "Hazırda seçim üçün qutu yoxdur." + action "Hazır hədiyyə qutularına bax" (link to the boxes listing). Error: inline alert (error) "Qutular yüklənmədi. Bağlantını yoxlayıb yenidən cəhd edin." + "Yenidən cəhd et"; focus moves to the alert (`role="alert"`).
Acceptance: radio semantics verified with a screen reader (name, price, capacity, state announced); disabled tiles keep their explanation without hover; `contentLocale` != page locale marks the name with `lang`.

## 4. Step 2: add items (`ItemsStep`, `ItemPicker`)
Order of interaction: (a) category tabs, (b) brand and price facets, (c) result grid, (d) selected-items list.
- Category tabs: APG tabs (`role=tablist`, roving tabindex, Left/Right/Home/End), data from `GET /api/v1/categories?boxEligible=true`; only categories with eligible items are shown, "Hamısı" first. The tab panel is the product grid. Selecting a category rebuilds the brand list and resets `page` (not other filters unless the brand no longer exists).
- Facets: reuse the builder filter panel (`components.md`, `.sheet--pk`): brand multi-select with counts (0-count disabled, search only when > 8 brands), price min/max with presets (`aria-pressed`), footer "Təmizlə" and "Nəticələri göstər (N)". Rail at >= 80rem; below it opens from "Filtrlər" as a bottom sheet (< 40rem) or left drawer. Count line `role="status"`.
- Grid: `GET /api/v1/products?boxEligible=true&inStock=true` with the filters; page size 12, numbered pagination on desktop, "Daha çox göstər" on mobile (button, focus stays on the first new card; count announced "12 məhsul əlavə olundu"). Row/card shows image (compact, no reveal here), name, brand, price (single variant) or range, and one button "Qutuya əlavə et". The button name is unique: aria-label "Qutuya əlavə et: {name}". The card is not a link; the name opens nothing (keeps the flow in one place).
- Single-variant product: the button adds quantity 1 immediately (focus stays on the button; live region "{name} qutuya əlavə olundu. 3 / 5 yer.").
- Multi-variant product: the button opens `VariantDialog` (native `dialog`): title = name, radio group per variant (label = option text, price, stock note), quantity stepper (min 1, max = min(stock, remaining slots)), primary "Qutuya əlavə et", secondary "Ləğv et". Esc cancels; focus returns to the triggering button; after adding, the toast-free live region announces as above.
- Already-added product (same variant): the button becomes the quantity stepper in place (− value +), at 0 the line is removed and the button returns; no duplicate lines (`duplicate-variant`).
- Age-restricted: by default these categories are not rendered at all (no tab, no placeholder; ADR-022 §4). The storefront has no age dialog for the builder yet (only the box detail views carry a restricted flag). If the owner enables restricted sales, use the 18+ dialog from `components.md` (tab takes focus on arrows, dialog opens on Enter/Space/click; "Xeyr, geri qayıt" autofocus; Yes remembered 30 days in `localStorage`), "18+" mark on tab and cards; a restricted item cannot be added before confirmation. Until then nothing is built; the server still returns `age-restricted`, which is shown as a generic item error (section 6).
- Selected-items list (below the grid on mobile, in the summary on desktop; also repeated read-only in step 4): `ul`, each row thumbnail, name, variant, quantity stepper, line price from the server only (see section 5), "Sil" button (aria-label "Sil: {name}"). Optional reorder: "Yuxarı" / "Aşağı" icon buttons (aria-label "Yuxarı apar: {name}") changing layer order only; no drag.
- Loading grid: 12 skeleton cards with fixed ratio, `aria-busy`, status "Məhsullar yüklənir…". Empty filtered: "Bu seçimlərə uyğun məhsul tapılmadı." + "Filtrləri təmizlə". Empty category (no eligible items anywhere): "Hazırda qutuya əlavə edilə bilən məhsul yoxdur." Error: alert "Məhsullar yüklənmədi." + "Yenidən cəhd et"; already added items stay.
Acceptance: every add/remove/quantity path works with keyboard; each action produces exactly one polite announcement; the Add button is disabled-and-explained (aria-disabled, text "Qutu doludur") when no slot remains, never hidden; keyboard focus never lands on a removed element (moves to the next row's remove button, or to the H2 when the list is empty).

## 5. Capacity, price and validation (`CapacityMeter`, `BuilderSummary`)
- Capacity: `role="meter"` with `aria-valuemin=0`, `aria-valuemax={capacitySlots}`, `aria-valuenow={used}`, `aria-valuetext="3 / 5 yer istifadə olunub"`. Visible text "3 / 5 yer" (red display numerals, xl) plus a row of square cells (filled square = used, outline = free; each cell 12px with 4px gap, wraps over 20 slots into a count only). Full box adds text "Qutu doludur"; over capacity swaps the meter to the error pattern: ember-300 text "Qutuya {used} yer lazımdır, tutum {capacity}" with an alert icon and a hatched fill (not colour only). Used slots = sum of quantities on the client for instant feedback; the server `used` in `over-capacity` is authoritative when they differ.
- Price: shown only from `BuilderValidation.priceMinor` (qepik integer, formatted by the shared formatter; no client arithmetic). Summary rows: "Qutu 20,00 ₼", "Məhsullar 120,00 ₼", "Cəmi 140,00 ₼" (`total` in red display numeral, tabular). Lines the server cannot resolve show "—" (text "qiymət yoxdur"), never 0. While a validation request is running keep the last values dimmed with `aria-busy` and a visually hidden "Qiymət yenilənir…"; the Next button stays enabled only when the latest response is `valid` for the current state.
- Validation timing: `POST /api/v1/box-builder/validate` debounced 400ms after the last change (immediately on step change and on Next), request-id guard so only the latest response is applied, abort on unmount. Items payload merges lines per variant. Client-side `giftMessage` > 200 code points is blocked at input; server remains the judge.
- Announcement: one `role="status"` live region (`aria-live="polite"`, `aria-atomic="true"`) in `BuilderSummary`, debounced 600ms, text like "3 / 5 yer. Cəmi 140,00 ₼." It is the only live region for count and price; per-row errors are not in it.
- Error mapping in section 6.
Acceptance: capacity and price meaning survive greyscale and forced-colors; NVDA/VoiceOver reads meter value text; rapid +/- clicking yields one announcement and no stale price; price in the UI always equals `priceMinor.total` of the latest response.

## 6. Error display from validate
Errors have a JSON pointer `path`. Map `/items/{i}/...` to the row at index i of the request (keep the payload order stable and record the index-to-line map with the request). Row error: below the row, icon + ember-300 text, `id` linked via `aria-describedby`, row `aria-invalid`. `/packagingId`, `/giftMessage`, `/items` map to the packaging tile group, the textarea or the list heading. A step summary alert (`role="alert"`, with links to the offending rows/fields) appears at the top of the step only after a failed Next or when the validation response arrives for an already-visited step; focus moves there on failed Next.

| code | Where | Copy (az) | Action |
|---|---|---|---|
| packaging-unknown | step 1 | "Seçdiyiniz qutu tapılmadı. Başqa qutu seçin." | clear packaging, go to step 1 |
| packaging-inactive | step 1 | "Bu qutu artıq satılmır. Başqa qutu seçin." | same |
| packaging-out-of-stock | step 1 | "Bu qutu stokda qalmayıb. Başqa qutu seçin." | same |
| no-items | step 2 | "Qutuya ən azı bir məhsul əlavə edin." | block Next |
| unknown-variant | row | "Bu məhsul tapılmadı." | row action "Sil" |
| unpublished | row | "Bu məhsul artıq satışda deyil." | "Sil" |
| age-restricted | row | "Bu məhsul qutuya əlavə edilə bilməz." | "Sil" |
| not-box-eligible | row | "Bu məhsul qutuya əlavə edilə bilməz." | "Sil" |
| out-of-stock | row | "Bu məhsul stokda qalmayıb." | "Sil" |
| insufficient-stock | row | "Stokda yalnız {available} ədəd var." | "Say: {available}" sets quantity |
| quantity-out-of-range | row | "Say {min} ilə {max} arasında olmalıdır." | stepper clamps |
| duplicate-variant | row | "Bu məhsul qutuda artıq var." | merge lines |
| over-capacity | meter, list heading | "Qutuya {used} yer lazımdır, tutum {capacity}. Məhsulları azaldın və ya daha böyük qutu seçin." | link "Qutunu dəyiş" (to step 1) |
| message-too-long | step 3 | "Mesaj {limit} simvoldan uzun ola bilməz." | counter turns error |
| message-invalid-characters | step 3 | "Mesajda dəstəklənməyən simvol var." | field error |

Unknown or future codes: generic "Qutunu yoxlamaq mümkün olmadı. Seçimlərinizi yoxlayın." Network/5xx/429: alert "Qiymət və uyğunluq yoxlanmadı. Yenidən cəhd edin." with "Yenidən cəhd et"; Next is disabled until a validation succeeds; the draft is kept. Row fix actions are real buttons with the row name in their label.
Acceptance: every code in `BUILDER_ERROR_CODES` has copy and a mapped location (unit-test the table is exhaustive); no error is colour-only; focus lands on the summary alert on a failed Next and each link moves focus to its field.

## 7. Step 3: message (`MessageStep`)
Label "Hədiyyə mesajı (könüllü)", help "Qutunun içinə qoyulacaq not. Ən çox 200 simvol." Textarea 4 rows, `maxlength` not set (so paste is never truncated silently); live counter below "{n} / 200" announced politely at 150, 190 and 200 only (not every key), error state above 200 with text "{n - 200} simvol artıqdır". Count in code points (`[...text].length`) to match the server. Newlines allowed. Preview block under the field shows the note in the serif face (read-only, `aria-hidden`; the textarea is the source of truth). "Mesajsız davam et" is simply Next with an empty field. Back and Next as elsewhere.
Acceptance: emoji and Azerbaijani letters (ə ğ ı ö ş ç ü) counted as one; focus returns to the textarea when message errors arrive.

## 8. Step 4: review (`ReviewStep`)
Read-only recap in strata order: packaging (name, image, price, "Qutunu dəyiş" link), item list (name, variant, quantity, line price), message in quotes (or "Mesaj yoxdur"), price breakdown, capacity "3 / 5 yer". Each block has an "Dəyiş" tertiary button that jumps to its step and returns focus to the matching heading after Back/forward. Re-validation runs on entry; if state is stale (variant removed since last visit) show a warning alert "Seçimlərinizdə dəyişiklik var" listing removed lines with text, then block the final action until resolved.
- Final action (no cart until M5): a real, focusable `button` with `aria-disabled="true"` (not `disabled`, so it stays in the tab order and can be explained), label "Səbətə əlavə et", visually the 40% disabled primary, with a visible sentence directly under it, always shown (not a tooltip): "Səbət tezliklə açılacaq. Seçiminiz bu cihazda saxlanılır." The sentence is linked via `aria-describedby`; activating the button does nothing except move focus to that sentence. No toast, no fake cart count, no success state. Beside it a secondary action "Seçimi saxla və çıx" is not built (out of scope); the draft already persists per section 2.
- Replace the explanation with the real action when M5 ships by removing `aria-disabled`; the label and position stay.
Acceptance: screen reader announces "Səbətə əlavə et, düymə, əlçatmaz. Səbət tezliklə açılacaq."; no network call on activation; review shows exactly the server price.

## 9. Global states
- First load: skeleton for stepper and step content until sessionStorage and packaging list resolve; no layout shift (reserved heights).
- Offline: alert (warning) "Bağlantı yoxdur. Seçimləriniz saxlanılır, yoxlama bağlantı bərpa olanda davam edəcək."; actions that need the server are aria-disabled with explanation.
- Reduced motion: item-added animation (`motion.md`, thumbnail into layer slot, 360ms) becomes an instant fill; announcements unchanged. Animations never delay focus.
- Forced colors / zoom: selected, disabled and error states use borders, icons and text, not fill alone.
- `lang`: product and packaging names with `contentLocale` != page locale carry `lang`. English route uses the same layout; "yer" -> "slots", copy via i18n keys.
- Focus ring: 3px `--mg-focus`, offset 2px, on every control; sticky bar and sheet never hide a focused element (WCAG 2.4.11).
- Contrast: only pairs from `brand.md` section 3. Red appears as display numerals (capacity, total) and the one filled primary per step.

## 10. Out of scope / follow-ups
Cart integration (M5), saved drafts per account, drag-and-drop reorder, per-item gift wrap, order of strata as price influence, shareable box links. Open owner questions: age dialog scope when restricted sales are enabled; whether packaging `description` markup is allowed (assume plain text).

## 10a. Implementation notes (MG-159)
- Code lives in `src/components/box-builder/`, `src/lib/box-builder-ui/`; one route folder `[locale]/oz-qutunu-yarat` (next-intl rewrites `/en/build-your-box` to it).
- The products API is cursor-only: "Daha çox göstər" at every width, no numbered pages and no `page` query.
- `validate` returns no per-line price, so item rows show none.
- Draft lines also keep name, variant label, thumbnail URL and content locale (display only, never prices).
- Filters are a rail at >= 64rem and an inline disclosure below; no price presets or brand search yet.
- The selected list sits under the grid at every width; the desktop summary shows layers, capacity and price.
- Unavailable packaging uses a native `disabled` radio with the reason in text.
- Offline shows the warning; server actions are not separately disabled beyond Next.

## 11. Acceptance checklist (QA)
1. Axe clean on all steps (desktop 1280, mobile 375, zoom 200%).
2. Keyboard-only complete path, 1 to 4, including variant dialog, filter sheet, error fixes.
3. Screen reader: stepper, meter, live region, errors and the disabled final action read as specified.
4. All 15 error codes show mapped copy; unknown code and network error fall back.
5. Price shown always equals server `priceMinor`; no client-side money arithmetic.
6. Reload restores state; invalid storage is ignored without a crash.
