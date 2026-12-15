# Admin catalog screens: categories, brands, attributes and options (M2 slice 1-2 UI)

Status: design spec for MG-113. Scope: the three admin areas whose APIs exist (MG-095 and earlier): categories, brands, attributes with options. Products, media and inventory are later slices; only their navigation place is reserved (section 1).

Authority order when documents disagree: real contracts (`src/contracts/catalog-taxonomy.ts`, `catalog-attributes.ts`, `catalog-admin-common.ts`) > plan `docs/architecture/m2-catalog-admin-plan.md` 3.1-3.3 > this file > the older `docs/design/pages/admin-catalog.md` (kept as the long-range product/discovery sketch). Where the older page differs, this file wins for these three areas. Differences that matter:
- Attribute types are `single_select | multi_select | number | boolean | text` (no colour type, no swatch hex, no "merge duplicates"); the API has no such fields, so none are drawn.
- Categories have no image, no visibility toggle; they have `status` (draft/published), `ageRestricted`, `restrictedSalesEnabled`, translations `az` (required) and `en` (optional), `position` and `parentId`.
- Brands have only `name` and `slug`.
- Surfaces are dark (revision 2, `brand.md`). Reuse `Admin.module.css` classes; no new colors.

Nothing here invents an endpoint. Every action below names the call it makes.

## 0. Shared rules (apply to all three areas)

### 0.1 Reused building blocks
| Need | Reuse | Notes |
|---|---|---|
| Page frame | `.page`, `.header` + `.title` (h1) + primary `Link`/button, as in `RolesWorkspace` | h1 box is 36px min, same y on all pages |
| Master-detail | `.layout` (list column 14-18rem, editor `1fr` from 1024px) | used by Attributes |
| Table | `.scroll` (focusable, labelled) + `.table`, `.numeric`, `.mono`, `.chip`, `.rowActions` | used by Brands and the category tree fallback |
| Forms | `.field`, `.label`, `.input`, `.select`, `.textarea`, `.hint`, `.error` | label above control, error below, `aria-invalid` + `aria-describedby` |
| Dialogs | `AdminDialog` `variant="modal"` (confirm, small forms) and `variant="drawer"` (editors) | `dismissOnBackdrop` stays `false` for every dialog in this spec: see 0.6 |
| Step-up | `useStepUp()` wrapper around every mutation | the existing TOTP dialog appears only when the API answers 401 `two-factor-required` |
| Loading | `LoadingRows` (role=status) | 6 rows lists, 4 rows for the attribute list |
| Errors | `ErrorState` (list load, role=alert, retry), `FailureText` (inline action failure) | |
| Forbidden | `Forbidden` component | |
| Concurrency | `adminFetch(..., { ifMatch: version })`, `failureKind === 'version'` | |

New patterns proposed (nothing else is new): (1) `ReorderList` with Up/Down buttons (0.7), (2) `LocaleFields` az/en tabs-free field pair (0.4), (3) `ConflictBanner` for 412 with keep-input behaviour (0.5). All three are built from existing classes plus a few rules that use existing tokens.

### 0.2 Permissions and visibility
| Capability | Permission | UI effect |
|---|---|---|
| See sections and data | `catalog.read` | nav items and pages shown |
| Create, edit, delete, reorder | `catalog.write` | action buttons, row actions and edit forms exist |
| Category `status` change draft <-> published | `catalog.publish` (also needed for any conditional step-up rule) | status select is enabled only with it |
| No `catalog.read` | none | nav item hidden; direct URL shows `Forbidden` (title "Giriş qadağandır", body "Bu bölməyə giriş icazəniz yoxdur.") |

Read-only mode (`catalog.read` without `catalog.write`): no "Yeni ..." button, no row action menu, no drag handles or Up/Down buttons, no delete. Row opens the same editor with every control `disabled` plus the note "Yalnız oxuma rejimi: dəyişiklik etmək üçün icazəniz yoxdur." (`.notice`, above the form). Disabled inputs keep readable contrast (text color unchanged; do not rely on opacity below 4.5:1). The server stays authoritative: a 403 `forbidden` on a write (permission removed mid-session) shows `FailureText` forbidden "Bu əməliyyat üçün icazəniz yoxdur." inline and leaves the form data intact.

### 0.3 Step-up (what the API requires)
Per plan 3.1-3.3 only one rule triggers step-up in this scope: conditional age-restriction rules on categories (section 2.6). Attribute, option and brand writes never need step-up. The UI does not pre-ask for TOTP: it calls the endpoint through `useStepUp()`; on 401 `two-factor-required` the existing dialog "Doğrulama" opens, and on success the same request is retried once. If the user cancels the dialog the form stays open with the inline message "Bu əməliyyat üçün iki addımlı doğrulama lazımdır." and the data intact. Before sending, the category form shows a hint (not a gate) when a rule will likely fire, so the prompt is not a surprise.

### 0.4 Translation fields (`LocaleFields`)
- Two stacked field groups, "Azərbaycanca" (required, always expanded) and "İngiliscə (könüllü)" (a `<details>`-style disclosure: collapsed when no `en` exists, expanded when it exists). No tabs, so keyboard order is linear and nothing is hidden from screen readers.
- Each group is `role="group"` with `aria-labelledby` pointing to its heading.
- Removing English: button "İngilis tərcüməsini sil" inside the English group (only when an `en` translation exists). It sets `translations.en = null` on save; before saving the group shows the muted note "Saxlayanda silinəcək" and a "Geri qaytar" link button. Not a confirm dialog (reversible until save).
- Entering any English field requires its `name`/`label` (the API rejects a new locale without it): inline error "İngilis tərcüməsi üçün ad vacibdir." on the name field.
- Character counters: shown only inside the final 20 percent of the limit ("112 / 120"), `aria-live` off, announced through the field hint on focus. Limits count code points, not UTF-16 units (matches `zLine`), so emoji or combined characters count once.

### 0.5 Validation, errors and the 412 version conflict
Field limits and errors come from the contract; messages are Azerbaijani:

| Server signal | Where | Message |
|---|---|---|
| `too_long` (zLine/zMultiline) | field | "Ən çox {max} simvol ola bilər." |
| min length (empty after trim) | field | "Bu sahə boş ola bilməz." |
| control or bidi character | field | "Mətndə yolverilməz simvol var." |
| slug regex | slug field | "Yalnız kiçik latın hərfləri, rəqəmlər və tire (məs. hediyye-qutulari)." |
| 409 `conflict` + `slug-taken` | slug field | "Bu keçid (slug) artıq istifadə olunur." |
| 409 `conflict` + `name-taken` | name field | "Bu ad artıq mövcuddur." |
| 409 `conflict` + `code-taken` | code field | "Bu kod artıq mövcuddur." |
| 422 `invalid-parent` | parent select | "Bu üst kateqoriya seçilə bilməz (dövr yaranır və ya dərinlik həddi aşılır)." |
| 422 `empty_patch` | never shown; Save is a no-op | form shows "Dəyişiklik yoxdur." (`role=status`) |
| 422 other | summary | "Göndərilən məlumat düzgün deyil." |

Form-level behaviour: on submit with errors, an error summary at the top of the form (`role="alert"`, heading "{n} xəta var. Düzəldin və yenidən saxlayın.", list of links to each invalid field) and focus moves to the summary; each field also shows its inline error. Focus returns to the first invalid field when the user activates a summary link. Server errors map to fields through `failure.fields` (pointer last segment: `name`, `slug`, `code`, `parentId`).

**412 version conflict (`version-mismatch`).** Requests carry `If-Match: "<version>"`. On 412:
1. Do not discard the form. Keep every typed value in state.
2. Reload the record silently (GET one). Show `ConflictBanner` (`role="alert"`, `.notice .noticeError`) above the form: "Bu qeyd başqa istifadəçi tərəfindən dəyişdirilib. Yeni versiya yükləndi, sizin dəyişikliklər saxlanıb." with buttons "Dəyişikliklərimi tətbiq et" (primary: re-submit user's changed fields against the new version) and "Yeni versiyanı göstər" (drops local edits, secondary).
3. Fields whose server value changed since the user opened the form get a marker line under them: "Serverdə dəyişib: {yeni dəyər}" (`.hint`, text only, no color-only signal).
4. Focus moves to the banner heading; it is `tabindex="-1"`.
5. Reorder conflicts (412 on `PUT .../order`) use the same banner but on the list (section 2.5, 4.5).
Deletes that return 412 show the same banner text and keep the confirm dialog closed.

### 0.6 Dialog backdrop and Escape
Rule (LES: dialogs with data are not dismissable by an outside click): every dialog and drawer in this spec keeps `dismissOnBackdrop={false}`. A mis-click outside must never drop typed data or cancel a destructive choice. Escape and the explicit "Ləğv et" / "Bağla" button close them.
- Drawer editor with unsaved changes: Escape or "Bağla" opens a small modal "Yadda saxlanmamış dəyişikliklər var" with "Yadda saxla" (primary), "Ataraq çıx", "Qal" (default focus on "Qal"). Without changes it closes at once.
- Confirm dialogs (delete, discard): default focus on the safe button (Ləğv et / Qal), never the destructive one. The destructive button uses `.danger`.
- On close, focus returns to the opener (native `showModal()` behaviour). If the opener was removed (row deleted), focus goes to the list heading (`tabindex="-1"`).
- Nested dialogs (step-up over a drawer): the step-up dialog is a later top layer; closing it returns focus to the drawer's Save button.

### 0.7 Reordering (WCAG 2.5.7 Dragging Movements)
Every order-able list (category siblings, attribute options) has a button path that does the same job as dragging; dragging is an enhancement only on pointer devices >= 768px.
- Each row has a handle area: a drag grip (pointer only, `aria-hidden`, not focusable) and two real buttons "Yuxarı apar" and "Aşağı apar" (icon buttons with visible 44x44px touch area on coarse pointers, 36px otherwise; accessible name includes the item: "{ad}: yuxarı apar").
- First item: "Yuxarı" `aria-disabled="true"`; last item: "Aşağı" `aria-disabled="true"` (use `aria-disabled`, keep focusable so focus does not jump; the button does nothing).
- Activating a button moves the row one place, keeps focus on the same button on the moved row, and announces through a polite live region: "{ad} {n}-ci yerə keçirildi (cəmi {m})."
- Keyboard on the row (optional shortcut, buttons remain primary): Alt+ArrowUp / Alt+ArrowDown move the focused row.
- Order is staged locally; a bar appears above the list: "Sıralama dəyişdirildi, hələ saxlanılmayıb." with "Sıranı saxla" (primary) and "Ləğv et". Leaving with a staged order triggers the unsaved dialog (0.6). Save sends the complete order in one request (below). While staged, other row actions on that list are disabled to avoid mixing versions.
- Below 768px, drag is off entirely; only the buttons exist.
- Reduced motion: no animated row travel; the row simply re-renders in place (respect `prefers-reduced-motion`).

### 0.8 Widths
| Width | Frame |
|---|---|
| 320 | single column, 16px side padding, `.header` primary button full width (existing `max-width: 40rem` rule), tables become stacked cards (label/value), drawers are full width, sticky bottom action bar in editors (Save + Cancel), 44px targets |
| 375 | same as 320 with a bit more breathing room; no horizontal scroll at 200% zoom (320 CSS px reflow, WCAG 1.4.10) |
| 768 | rail collapsed (overlay drawer), tables show main columns, low-priority columns hidden, editors in 36rem drawer from the right, 2-column form rows for short fields (code + type, name + slug) |
| 1024 | rail 256px, `.layout` master-detail for Attributes, category tree + inline detail panel, full tables |
| 1440 | content max 1440, same layout as 1024; extra width goes to the detail/editor column, lists do not stretch past ~48rem |

Touch targets: 36px on desktop controls (`--mg-target-admin`), 44px under 768px or `pointer: coarse` for every button, checkbox row and row action. Focus ring: existing 3px `--mg-focus` outline, never removed; sticky bars must not cover a focused field (`scroll-padding-block-end` = bar height, WCAG 2.4.11).

### 0.9 Page announcements
On route change the h1 receives focus (existing behaviour, `tabindex="-1"`). After a successful save the toast/status "Yadda saxlanıldı." is a `role="status"` region (polite). Failures that need action are `role="alert"`. Never both for the same event.

## 1. Navigation and breadcrumb

Add one nav group "Kataloq" to `ADMIN_SECTIONS` (frontend slice 1; the type `label`/`hint` unions extend):

| Item | Route | Permission | Label key |
|---|---|---|---|
| Kateqoriyalar | `/admin/kateqoriyalar` | `catalog.read` | `navCategories` |
| Brendlər | `/admin/brendler` | `catalog.read` | `navBrands` |
| Atributlar | `/admin/atributlar` | `catalog.read` | `navAttributes` |

Order in the rail: Kataloq group below the existing operations items and above Audit. Dashboard card hints (one line each): "Kateqoriya ağacı və sıralama", "Məhsul brendləri", "Atributlar və seçimlər".

Reserved, not rendered until built (no dead links, no disabled placeholders that confuse screen readers): "Məhsullar" (`/admin/mehsullar`, `catalog.read`), "Media" (`/admin/media`, `media.write`/`catalog.read`). The Kataloq group is laid out so these slot in as the first two items, ahead of Kateqoriyalar.

Breadcrumb (top bar, `nav aria-label="Naviqasiya yolu"`, `ol`, last item `aria-current="page"`, not a link): `İdarəetmə / Kataloq / Kateqoriyalar`. When a detail is open: `... / Kateqoriyalar / {ad}`; creating: `... / Yeni kateqoriya`. Mobile (<768): only the last two crumbs, with the parent as a "Geri" link; the h1 stays the page name.

Selected item state is in the URL (`?category=<id>|new`, `?brand=<id>|new`, `?attribute=<id>|new`) like `?role=` in Roles, so reload, back button and links work. Closing an editor clears the param and returns focus to the row that opened it.

## 2. Categories (`/admin/kateqoriyalar`)

Endpoints: GET `/admin/categories` (full tree in one response, `nextCursor: null`), GET one (ETag), POST, PATCH (If-Match), DELETE (If-Match), PUT `/admin/categories/order`.

### 2.1 Layout
- h1 "Kateqoriyalar", primary "Yeni kateqoriya" (`catalog.write` only).
- Tree is rendered as a nested list (`ul` > `li` with `role="tree"` semantics is NOT used; a plain nested list with real buttons is more robust on all assistive tech). Each node row, left to right: expand/collapse button (only if it has children; `aria-expanded`, name "{ad} alt kateqoriyalarını göstər/gizlət"), name (link/button that opens the editor), status chip ("Qaralama" / "Dərc olunub"), "Yaş məhdudiyyəti" chip when `effective.isRestricted` (text chip with the suffix "(irsi)" when inherited and `ageRestricted` is false), product count (`productCount`, "{n} məhsul"), reorder Up/Down buttons, row menu "Əməliyyatlar" (Redaktə et, Alt kateqoriya əlavə et, Sil).
- Indent: 24px per level (token `--mg-space-5`), max depth shown matches the server limit (the tree trigger returns 422 `invalid-parent` past it; the UI does not guess the limit, it surfaces the server error).
- Default expansion: roots expanded one level; expansion state kept in `sessionStorage` per user, not in the URL.
- Roots are one sibling group (`parentId: null`); each node's children are another. Reorder acts within one group only.
- 1024+: tree left (`minmax(18rem, 28rem)`), the editor opens in the right column (`.layout`). Below 1024: editor opens as a drawer (`AdminDialog variant="drawer"`) with title "Kateqoriyanı redaktə et" / "Yeni kateqoriya".
- 320/375: each node is a card row: name and chips on line 1, count + actions on line 2; indent reduced to 16px with a left rule; actions behind "Əməliyyatlar" (menu button) except Up/Down which stay visible when reorder mode is on.

### 2.2 Tree behaviour and keyboard
- Tab order: h1 skip target, "Yeni kateqoriya", then per visible row: expand button, name link, Up, Down, row menu. A long tree is therefore long to tab through; to shorten it, "Sıralama rejimi" toggle (button, `aria-pressed`) shows Up/Down only while on (default off, so default Tab path is expand, name, menu). The toggle is hidden in read-only mode.
- Row menu: a menu button (`aria-haspopup="menu"`, `aria-expanded`), items are `role="menuitem"`; Esc closes and returns focus to the button; Arrow Up/Down moves; Home/End; Tab closes it.
- Expand/collapse: Enter/Space on the button; announces via `aria-expanded` only.
- "Hamısını aç" / "Hamısını bağla" buttons above the tree (enabled when the tree has any child).
- Search: not provided (the whole tree is already loaded, roots are few); a client-side filter "Kateqoriya axtar" input (`type="search"`) is allowed and expands matching ancestors; results count in a polite `role=status`: "{n} nəticə". Clearing returns to the previous expansion state.

### 2.3 Create and edit form (drawer or right column)
Fields in order (this is also the Tab order):
1. "Ad (Azərbaycanca)" `translations.az.name`, required, max 120.
2. "Keçid (slug)" `translations.az.slug`, optional on create (server uses the slugified name; hint: "Boş buraxsanız addan yaradılır."), max 80, pattern per contract. On edit changing the slug shows the note "Köhnə keçid yeni keçidə yönləndiriləcək." (server writes a redirect).
3. "Təsvir" `description`, multiline, max 2000, optional, clearable.
4. "SEO başlığı" max 70, "SEO təsviri" max 200, optional, clearable (collapsed under a disclosure "SEO" to keep the form short).
5. "Üst kateqoriya" `parentId`: a `select` listing the tree indented with "— " per level and a first option "Üst səviyyə (kök)". On edit the category itself and its descendants are removed from the options (the server also returns `invalid-parent`). The select is a native `select`: accessible, works on phones.
6. "Status" `status` (Qaralama / Dərc olunub). Enabled only with `catalog.publish`; otherwise disabled with hint "Statusu dəyişmək üçün dərc etmə icazəsi lazımdır." New categories are created as Qaralama by default; creating directly as published needs `catalog.publish`.
7. "Yaş məhdudiyyəti" checkbox `ageRestricted` with hint "Bu kateqoriya və alt kateqoriyaları məhdudiyyətli sayılır."
8. "Məhdud satışa icazə" checkbox `restrictedSalesEnabled`, enabled only when 7 is checked (else disabled with the hint "Əvvəlcə yaş məhdudiyyətini işarələyin."). Unchecking 7 also clears 8 on the server: the checkbox visibly unchecks and a polite status says "Məhdud satış da söndürüldü."
9. "İngiliscə (könüllü)" `LocaleFields` group with the same name/slug/description/SEO fields.
10. Read-only block "Faktiki vəziyyət" (`.defs`): effective restricted yes/no, effective sales enabled yes/no, product count, created, updated (numeric dates, existing `format-date`).
11. Actions: "Yadda saxla" (primary), "Ləğv et"; "Sil" (`.danger`, left aligned, edit mode and `catalog.write` only).

Patch sends only changed fields (JSON Merge Patch); `null` clears optionals; an unchanged form answers "Dəyişiklik yoxdur." and does not call the API.

### 2.4 Step-up and confirmation on risky changes
Plan 3.1 rules the UI must anticipate (hint shown before submit, step-up dialog only if the server asks):
- Turning `restrictedSalesEnabled` on, or removing restriction anywhere in the old/new subtree (clear `ageRestricted`, or re-parent out of a restricted branch), needs `catalog.publish` and a fresh TOTP. Before save, a `.notice` appears: "Bu dəyişiklik yaş məhdudiyyətini azaldır və ya satışı açır. Təsdiq üçün doğrulama kodu istənəcək." Turning it off or turning restriction on needs only `catalog.write` (fast stop) and shows no notice.
- If the user lacks `catalog.publish` the server answers 403 `forbidden`; the form shows "Bu dəyişiklik üçün dərc etmə icazəsi lazımdır." and keeps all input.
- Re-parenting (changing the select) shows the note "Alt kateqoriyalar da köçürüləcək." when the node has children.

### 2.5 Reorder (PUT `/admin/categories/order`)
- Applies to one sibling group: body `{ parentId, items: [{ id, version }] }` must list exactly the current siblings. The UI sends the group in the staged order with each row's current `version`.
- Controls and live announcements per 0.7. After "Sıranı saxla" success: positions and versions update from `CategoryOrderResult`, status "Sıralama saxlanıldı.", focus stays on the button that was last used.
- 412: someone changed a sibling or the sibling set. Show `ConflictBanner` on the list, reload the tree, drop the staged order, keep a copy: banner text "Siyahı başqa istifadəçi tərəfindən dəyişdirilib. Yeni sıra yükləndi; sıralamanı yenidən tətbiq edin." (the reordering is cheap to redo and a partial merge would be guessing).
- Moving a node to a different parent is not drag: use the "Üst kateqoriya" select in the form (PATCH). Cross-level drag is not supported.

### 2.6 Delete
- "Sil" opens a modal "Kateqoriyanı sil": "{ad} kateqoriyası silinəcək. Bu əməliyyat geri qaytarılmır." Buttons "Ləğv et" (default focus) and "Sil" (`.danger`). Busy state disables both.
- 409 `in-use` (children or product links): modal closes, form-level alert `role="alert"`: "Bu kateqoriyanı silmək olmaz: içində alt kateqoriyalar və ya məhsullar var. Əvvəlcə onları köçürün və ya silin." When `productCount > 0` the delete button is not disabled in advance (counts can be stale); the server decides, but the confirm text adds "Bu kateqoriyada {n} məhsul var." when `productCount > 0`.
- 412: `ConflictBanner`, nothing deleted.
- Success: row removed, polite status "Kateqoriya silindi.", focus to the next row's name link, or the list heading when none; the right column returns to the empty detail hint.

### 2.7 States
| State | Presentation |
|---|---|
| Loading | `LoadingRows rows=6` inside the tree region; h1 and primary button already visible |
| Empty (first use) | "Hələ kateqoriya yoxdur." + "Məhsulları qruplaşdırmaq üçün ilk kateqoriyanı yaradın." + primary "Yeni kateqoriya" (write) or text only (read-only) |
| Filter empty | "Heç nə tapılmadı." + "Filtri təmizlə" |
| Error (load) | `ErrorState` with "Məlumat yüklənmədi." + reason + "Yenidən cəhd et" |
| Forbidden (no read) | `Forbidden` |
| Read-only | see 0.2 |
| Saving | Save disabled (`aria-busy`), status "Saxlanılır…" |
| Offline | `FailureText` network: "Serverlə əlaqə qurula bilmədi." inline, data kept |
| Session expired (401 `unauthenticated`) | existing session flow; typed data is not preserved across sign-in, so the message adds "Daxil olduqdan sonra yenidən daxil edin." |
| Selected id not found | right column "Bu kateqoriya tapılmadı." with link back |

## 3. Brands (`/admin/brendler`)

Endpoints: GET `/admin/brands?q=` (all rows, `nextCursor: null`), GET one (ETag), POST, PATCH (If-Match), DELETE (If-Match). Contract: `name` 1-80, `slug` optional (<=80, pattern). No English, no step-up, no reorder (alphabetical by server).

### 3.1 Layout
- h1 "Brendlər", primary "Yeni brend".
- Toolbar: one search field "Brend axtar" (`q`, URL-held, 300ms debounce, min 1 char, Enter submits immediately; "Təmizlə" appears when set). Search result count in a polite status "{n} brend".
- Table (`.table` inside `.scroll`): columns Ad (identity), Keçid (`.mono`), Məhsul sayı (`.numeric`, `productCount`), Yeniləndi (numeric date), Əməliyyatlar (Redaktə et, Sil). Whole name cell is the "Redaktə et" link.
- Priority when narrow: 1024+ all; 768-1023 hide "Yeniləndi"; <768 stacked rows with label/value pairs (Ad, Keçid, Məhsul sayı), actions as two buttons.
- 320: card per brand, name wraps (`overflow-wrap: anywhere`), no horizontal scroll.
- Editing in a modal (`AdminDialog variant="modal"`), since the form has two fields.

### 3.2 Form
Order: "Ad" (required, 80), "Keçid (slug)" (optional on create, hint "Boş buraxsanız addan yaradılır.", 80, pattern), then "Yadda saxla" / "Ləğv et". Edit mode adds "Sil" (`.danger`) at the start of the actions row. Brand slug change shows no redirect note (brand slugs are only filter values): hint "Keçid süzgəc dəyərlərində istifadə olunur." Errors: `name-taken` -> "Bu ad artıq mövcuddur." (field `name`, case-insensitive on server), `slug-taken` -> "Bu keçid (slug) artıq istifadə olunur."
Backdrop click: no dismiss. Escape/"Ləğv et" with edits -> unsaved dialog (0.6).
After create: the dialog closes, the new row gets focus, polite status "Brend yaradıldı."

### 3.3 Delete
Modal "Brendi sil": "{ad} brendi silinəcək." 409 `in-use` -> alert in the table region: "Bu brendi silmək olmaz: {n} məhsul ona bağlıdır." (count from the last loaded `productCount`; if 0 shows "Bu brend istifadə olunur."). 412 -> `ConflictBanner`.

### 3.4 States
Loading `LoadingRows rows=6`; empty first-use "Hələ brend yoxdur." + "Yeni brend"; search empty "Heç nə tapılmadı." + "Təmizlə"; error `ErrorState`; forbidden `Forbidden`; read-only per 0.2 (no actions column, row opens read-only dialog).

### 3.5 Keyboard order
h1 -> "Yeni brend" -> search -> "Təmizlə" (if shown) -> table scroll container (focusable, `aria-label="Brendlər cədvəli"`) -> per row: "Redaktə et" link, "Sil" button -> status regions (not focusable).

## 4. Attributes and options (`/admin/atributlar`)

Endpoints: GET `/admin/attributes` (all, with options), GET one (ETag), POST, PATCH (If-Match), DELETE (If-Match); options: POST `/{id}/options`, PATCH and DELETE `/{id}/options/{optionId}`, PUT `/{id}/options/order`. Options have no own version: every option write sends `If-Match` of the parent attribute, and the response returns the new attribute ETag/version that the UI must keep for the next option call (otherwise the second consecutive option edit gets 412).

### 4.1 Layout (master-detail, like Roles)
- h1 "Atributlar", primary "Yeni atribut".
- 1024+: `.layout`: left list `nav aria-label="Atributlar siyahısı"` (rows are `Link` with `aria-current="page"`, show name and a type chip, a "Variant oxu" chip when `isVariantAxis`), right editor. Selection in `?attribute=<id>|new`.
- Below 1024: the list is full width; selecting a row opens the editor as a drawer (`variant="drawer"`), which on 320/375 is full width with a sticky bottom action bar.
- Row chips (text, not color-only): type label ("Tək seçim", "Çox seçim", "Rəqəm", "Bəli/Xeyr", "Mətn"), "Filtrdə" (`isFilterable`), "Kəşf" (`isDiscovery`), "Variant oxu" (`isVariantAxis`). Option count "{n} seçim" for select types.
- Order of the list: server order (position then name); there is no list-level reorder in this slice (no endpoint to order attributes; `position` is a plain number field in the form, 0-100000).

### 4.2 Attribute form
Fields in order:
1. "Kod" `code`: required on create, `^[a-z][a-z0-9_]{1,40}$`, hint "Kiçik latın hərfləri, rəqəm və alt xətt; 2-41 simvol. Sonradan dəyişdirilmir." Edit mode: read-only text in `.mono` (not a disabled input) with the same hint. Errors: `code-taken` -> "Bu kod artıq mövcuddur.", pattern -> "Kod kiçik hərflə başlamalı, yalnız a-z, 0-9 və _ ola bilər (2-41 simvol)."
2. "Tip" `type`: native select: Tək seçim, Çox seçim, Rəqəm, Bəli/Xeyr, Mətn. On edit, changing the type is allowed by the contract, but the API refuses it when values exist (409 `in-use`): the select stays enabled when `options.length === 0`; when the attribute has options the select is disabled with the hint "Tip dəyişdirilə bilməz: bu atributun seçimləri var." (the UI uses what it knows; the server is still the judge, so a 409 shows the same text inline if usage exists elsewhere, e.g. product values).
3. "Ölçü vahidi" `unit` (max 20): shown only when type is "Rəqəm" (the API rejects unit on other types with 422); hidden otherwise and cleared (sent as `null` when switching away on a new form; `AttributeCreateBody` omits it).
4. Checkboxes in a `fieldset` "Görünmə və istifadə" with legend:
   - "Filtrdə göstər" `isFilterable` (disabled for type Mətn, hint "Mətn atributu süzgəc ola bilməz.")
   - "Hədiyyə kəşfində istifadə et" `isDiscovery` (disabled for Mətn, same hint)
   - "Məhsul səhifəsində göstər" `showOnPdp`
   - "Variant oxu" `isVariantAxis` (enabled only for type "Tək seçim", hint "Variantlar bu atributun seçimlərinə görə ayrılır." For other types disabled with "Yalnız tək seçimli atribut variant oxu ola bilər.") Changing it on an attribute that already has values gets 409 `in-use`: inline "Variant oxu dəyişdirilə bilməz: atribut məhsullarda istifadə olunur."
   Changing the type to a value that makes a ticked checkbox invalid (to Mətn: filter/discovery; away from single_select: axis) unticks and disables them, with a polite status "Uyğun olmayan seçimlər söndürüldü." The API's 422 type-rules errors are shown on those checkboxes with the same hints if they slip through.
5. "Mövqe" `position` (number, 0-100000, optional, `inputmode="numeric"`, hint "Kiçik rəqəm əvvəldə görünür.").
6. "Ad (Azərbaycanca)" `translations.az.name` (required, 80) and the English group (`LocaleFields`, name only, 80).
7. Actions: "Yadda saxla", "Ləğv et", "Sil" (`.danger`).
Because type constrains the other fields, fields 3-4 are disabled/hidden in the same render as the type change (no second step).

### 4.3 Options section (select types only)
Shown below the form as `h3 "Seçimlər"` only when type is Tək seçim or Çox seçim. For other types the section is replaced by the note "Bu tipin seçimləri yoxdur." (The server answers 422 to option calls for non-select types, so the UI never offers them.) A new unsaved attribute shows "Seçimləri əlavə etmək üçün əvvəlcə atributu saxlayın." (options need an attribute id).
- Option list (`ol`, ordered): per row: label (az; en shown muted when present, "EN: ..."), `code` (`.mono`), Up/Down buttons (0.7), "Redaktə et", "Sil". On 320/375 the row stacks: label and code, then buttons in a row.
- Add: button "Seçim əlavə et" opens a modal "Yeni seçim" with fields in this order: "Ad (Azərbaycanca)" (required, `label`, 80), "Kod" (`code`, `^[a-z0-9][a-z0-9_-]{0,60}$`, 1-61 chars, hint "Kod vacibdir. Addan avtomatik təklif olunur, dəyişə bilərsiniz."), English group. Because the contract requires `code` and does not auto-generate it, the form prefills the code from the az label (client-side lowercase, ASCII fold: ə->e, ı->i, ö->o, ü->u, ş->s, ç->c, ğ->g, spaces to `-`) and the user may edit it before saving. Errors: `code-taken` -> "Bu kod artıq mövcuddur."
- Edit: same modal, title "Seçimi redaktə et". Changing `code` shows the hint "Kodu dəyişmək süzgəc və məhsul dəyərlərinə təsir edə bilər." (code is part of facet values).
- Option delete: modal "Seçimi sil": "{ad} seçimi silinəcək." 409 `in-use` -> inline alert in the options section: "Bu seçimi silmək olmaz: məhsullarda istifadə olunur."
- Add, edit, delete each send `If-Match` = current attribute version; on 200 the UI replaces local attribute version from the response. 412 -> `ConflictBanner` at the options section top: reload the attribute, keep the modal's data open (the add/edit modal stays open with its data and the banner appears inside the modal), then "Dəyişikliklərimi tətbiq et" re-sends with the new version.
- Option reorder: staged order with the bar "Sıralama dəyişdirildi, hələ saxlanılmayıb." -> "Sıranı saxla" -> PUT `/options/order` with every option id once. 412 -> list banner, reload, staged order dropped (redo).
- Upper limit: the order endpoint accepts at most 500 options; at 500 "Seçim əlavə et" is disabled with "Ən çox 500 seçim ola bilər."

### 4.4 Delete attribute
Modal "Atributu sil": "{ad} atributu və onun {n} seçimi silinəcək." 409 `in-use` -> inline alert: "Bu atributu silmək olmaz: məhsullarda və ya süzgəclərdə istifadə olunur." 412 -> `ConflictBanner`.

### 4.5 Keyboard and focus
Tab order (desktop master-detail): skip link, h1, "Yeni atribut", list rows (one stop per link; roving is not used), then the editor: Kod, Tip, Ölçü vahidi, 4 checkboxes, Mövqe, Ad (az), English group disclosure, Seçimlər header, "Seçim əlavə et", per option row (Up, Down, Redaktə et, Sil), Yadda saxla, Ləğv et, Sil. Selecting a row moves focus to the editor heading (`tabindex="-1"`, `h2`). Creating moves focus to the "Kod" field. After saving a new attribute the URL switches to its id and focus goes to the "Seçim əlavə et" button if the type is select, else to the editor heading.

### 4.6 States
Loading: list `LoadingRows rows=4`, editor skeleton `rows=4`. Empty first-use: "Hələ atribut yoxdur." + "Süzgəc və variantlar atributlardan yaranır. İlk atributu yaradın." + "Yeni atribut". No selection: `.notice` "Redaktə etmək üçün siyahıdan atribut seçin." (same pattern as Roles). Error: `ErrorState`. Forbidden: `Forbidden`. Read-only: form disabled, options list without actions and without Up/Down, "Seçim əlavə et" absent. No options yet (select type): "Hələ seçim yoxdur." + "Seçim əlavə et".

## 5. Accessibility checklist (WCAG 2.2 AA, testable)
- 1.3.1/4.1.2: real `button`, `a`, `label`, `fieldset/legend`, `ol`; no `role="tree"`/grid emulation. Status chips are text.
- 1.4.1: no meaning by color alone (chips carry text; errors have text plus `aria-invalid`).
- 1.4.3/1.4.11: text 4.5:1, borders and focus ring 3:1 against the dark surfaces (tokens already verified); disabled controls keep legible text.
- 1.4.10: no horizontal scroll at 320px except the focusable data table container (never needed at 320 because tables stack).
- 2.1.1/2.1.2: all of 0.7 and every menu operable by keyboard, no trap; dialogs trap via native `showModal()` and Escape leaves.
- 2.4.3/2.4.7/2.4.11: focus order as listed per screen; visible focus; sticky bar uses `scroll-padding`.
- 2.5.7: reorder via buttons (0.7). 2.5.8: targets >= 24px (36px desktop, 44px touch).
- 3.2.2/3.3.1/3.3.3: errors named in text with the correct fix; summary + inline.
- 3.3.7 (redundant entry): conflict flow keeps typed input; English fields are not re-asked.
- 4.1.3: status messages through `role="status"`/`alert` as specified; no toast that auto-dismisses before 6 seconds and it stays in the DOM until read.
- Language: `lang="az"` on the page; English field groups use `lang="en"` on the inputs so screen readers pronounce them correctly.
- Prefers-reduced-motion respected; no motion is needed for any state.

## 6. Copy bank (new strings; keys under `admin.catalog.*`, existing `admin.common.*` reused)
Section names: Kataloq, Kateqoriyalar, Brendlər, Atributlar. Buttons: Yeni kateqoriya, Yeni brend, Yeni atribut, Seçim əlavə et, Alt kateqoriya əlavə et, Sıralama rejimi, Sıranı saxla, Yuxarı apar, Aşağı apar, Hamısını aç, Hamısını bağla, İngilis tərcüməsini sil, Geri qaytar, Dəyişikliklərimi tətbiq et, Yeni versiyanı göstər. Status: Qaralama, Dərc olunub, Yaş məhdudiyyəti, irsi. All other strings are given inline in the sections above and move to `src/messages/az.json` (English `en.json` counterparts written by the frontend slice; admin UI is Azerbaijani-first, English file only if the project already maintains it for admin).

## 7. Implementation slices and target files

Each slice is independently verifiable (unit + one Playwright/axe flow + the checks in its "Verify" line). Existing files are reused; new files live under `src/components/admin/catalog/` unless noted.

| # | Slice | Files | Verify |
|---|---|---|---|
| F0 | Shared catalog UI: `LocaleFields`, `ConflictBanner`, `ReorderList` (buttons, live region, staged order), `useUnsavedGuard`, error-summary component, slug/code helpers (`az-fold-code`) | `catalog/LocaleFields.tsx`, `ConflictBanner.tsx`, `ReorderList.tsx`, `use-unsaved-guard.ts`, `ErrorSummary.tsx`, `catalog-codes.ts` (+ `.test.ts` for code folding, move-by-one logic and staged-order diff), small additions to `Admin.module.css` | unit tests; axe on a story/page harness; keyboard-only reorder test |
| F1 | Navigation and permissions: `ADMIN_SECTIONS` group, label/hint keys, route stubs with `Forbidden`, breadcrumb; messages | `sections.ts`, `src/messages/az.json`, `src/app/admin/(shell)/kateqoriyalar|brendler|atributlar/page.tsx`, `access.ts` if the gate list is there | hidden nav without `catalog.read`; 403 content on direct URL |
| F2 | Brands (simplest full CRUD) | `catalog/BrandsWorkspace.tsx`, `BrandDialog.tsx`, `brands-api.ts` (typed `adminFetch` calls; `AdminMethod` gains `PUT` and `DELETE`: edit `admin-api.ts`) | table at 320/768/1024, create/edit/delete, `name-taken`/`slug-taken`/`in-use`, 412 keep-input, read-only mode |
| F3 | Attributes (form, type rules) | `catalog/AttributesWorkspace.tsx`, `AttributeEditor.tsx`, `attribute-rules.ts` (pure type/checkbox rules, tested) | rules unit tests, master-detail 1024 vs drawer < 1024, 409 messages, 412 flow |
| F4 | Options (list, modal, reorder, attribute-version threading) | `catalog/OptionsSection.tsx`, `OptionDialog.tsx`, `option-reorder.ts` | consecutive option edits use the returned version, reorder by buttons, 500 limit |
| F5 | Categories tree + form | `catalog/CategoriesWorkspace.tsx`, `CategoryTree.tsx`, `CategoryEditor.tsx`, `category-tree.ts` (build, descendants for the parent select, effective-restriction label; tested) | tree 320-1440, parent select excludes subtree, reorder PUT body shape, delete 409, age-restriction step-up retry via `StepUpProvider` |
| F6 | End-to-end and accessibility pass | `tests/e2e/admin-catalog.spec.ts` (Playwright + axe at 320/768/1024), manual screen reader notes | axe zero serious/critical, keyboard-only create/reorder/delete for each area |

Order F0 -> F1 -> F2 -> F3 -> F4 -> F5 -> F6; F2 first because it proves the shared patterns on the smallest contract. Backend dependency: none for these slices (APIs shipped in MG-095); `AdminMethod` extension is a client-only change.

## 8. Open points for Team Lead (decisions taken here, change if you disagree)
1. Mobile editing is allowed for these three areas (forms are short; shell page 'heavy editors read-only' is not applied), but drag is off below 768px.
2. No list-level ordering for attributes (no endpoint); `position` is a plain number field.
3. Option `code` is required by the contract, so the form prefills it from the label (editable) instead of hiding it.
4. Step-up appears only for the category age-restriction rules; the UI never asks TOTP in advance.
5. Reserved nav entries (Məhsullar, Media) are not rendered until their slices exist.
