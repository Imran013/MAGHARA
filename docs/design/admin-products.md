# Admin products, variants, media and inventory screens (M2 slice 3-5 UI)

Status: design spec for MG-122. Scope: products (list, editor, variants, publish/unpublish/archive with conditional step-up), media (upload, gallery, reorder, alt text) and inventory (stock list, adjust, movements). Backend slices 3-5 shipped (MG-121 and earlier).

Authority order: real contracts (`src/contracts/catalog-products.ts`, `media-admin.ts`, `inventory-admin.ts`, `catalog-admin-common.ts`) > plan `docs/architecture/m2-catalog-admin-plan.md` 3.4-3.6 and D1-D10 > this file > older sketches. `docs/design/admin-catalog.md` is the shared base: every rule in its section 0 (reused blocks, permissions, step-up, `LocaleFields`, validation and 412 `ConflictBanner`, dialogs, reorder, widths, announcements) applies here unchanged and is only referenced, not repeated. Section numbers below like "catalog 0.5" mean that file. No new colors; reuse `Admin.module.css`.

Nothing here invents an endpoint. Gaps that the contracts leave are listed in section 9 and handled with the least-surprise default.

## 0. Contract facts the UI must respect

| Fact | Source | UI consequence |
|---|---|---|
| Money is whole qepik (`priceMinor`, `compareAtMinor`, 0 .. 10^12) | `money_minor` | Inputs show manat with two decimals ("12,50 AZN"); convert to integer qepik on submit; reject more than 2 decimals; never send floats |
| Product statuses `draft`, `published`, `archived`; kinds `standard`, `gift_box` | contract | Create is always `draft`. `gift_box` creation is 422 in M2 (D6): the kind is not offered on create; list/detail may show it read-only "Hədiyyə qutusu" |
| Product `version` covers translations, categories, media order, attribute values and the variant set; each variant has its own `version` | plan 3.6 | Product PATCH, delete, publish, unpublish, archive, variant create send the product ETag. Variant PATCH/DELETE send the variant ETag. Keep both in state and refresh from every response |
| No media list endpoint (D7); media has no version (D3) | plan | A product's gallery is built from `ProductDto.media` ids plus `GET /admin/media/{id}` per id; alt edit is last-write-wins, no `If-Match`, no `ConflictBanner` |
| Inventory adjust needs `Idempotency-Key` (D4) | plan | UI generates one key per dialog open and reuses it on retry; a new key only after the user changes the values |
| `lowStockThreshold` is not editable (D8) | plan | Show it as read-only text; no edit control |
| `inventory` on a variant is null for gift boxes | `VariantDto` | Show "Stok izlənmir" instead of numbers |

## 1. Permissions and visibility

| Capability | Permission | UI effect |
|---|---|---|
| See products, variants, media view | `catalog.read` | nav "Məhsullar", list, editor read-only |
| Create, edit, delete product; variants; link/reorder media in the product | `catalog.write` | "Yeni məhsul", form controls, variant actions, delete |
| Upload, edit alt, delete media | `media.write` | "Şəkil yüklə", alt edit, "Şəkli sil". Without it the gallery is view-and-reorder only if `catalog.write` |
| Publish, unpublish, archive; lifting restriction on a product | `catalog.publish` | status action buttons exist only with it; otherwise the status chip and a hint "Statusu dəyişmək üçün dərc etmə icazəsi lazımdır." |
| See stock and movements | `inventory.read` | nav "Stok", stock block in the variant row |
| Adjust stock | `inventory.adjust` | "Stoku düzəlt" button |

Read-only mode follows catalog 0.2 (notice, disabled controls with readable contrast). Direct URL without the read permission shows `Forbidden`. A 403 on a write shows `FailureText` "Bu əməliyyat üçün icazəniz yoxdur." and keeps input.

## 2. Navigation

Extend the "Kataloq" group (reserved slots from catalog section 1). Order: Məhsullar, Media is NOT a nav item (D7: no library endpoint), Kateqoriyalar, Brendlər, Atributlar; "Stok" sits in the same group after Atributlar.

| Item | Route | Permission | Label key |
|---|---|---|---|
| Məhsullar | `/admin/mehsullar` | `catalog.read` | `navProducts` |
| Stok | `/admin/stok` | `inventory.read` | `navInventory` |

Dashboard card hints: "Məhsullar, variantlar və şəkillər", "Anbar qalığı və hərəkətlər".

Breadcrumb as catalog section 1: `İdarəetmə / Kataloq / Məhsullar`, `... / Məhsullar / {ad}`, `... / Yeni məhsul`, `... / Stok / {SKU}`.

URL state: `?q=&status=&kind=&categoryId=&brandId=&missingEn=&sort=` on the list; the editor is a route `/admin/mehsullar/{id}` and `/admin/mehsullar/yeni` (a full page, not a drawer, because the aggregate is large). Stock: `?q=&lowStock=true`, movements open as a drawer `?item=<itemId>`.

## 3. Products

### 3.1 List (`/admin/mehsullar`), GET `/admin/products`
- h1 "Məhsullar"; primary "Yeni məhsul" (`catalog.write`).
- Toolbar, tab order: search "Məhsul axtar" (`q`, 300 ms debounce, Enter submits, "Təmizlə"), "Status" select (Hamısı, Qaralama, Dərc olunub, Arxivlənib), "Növ" select (Hamısı, Standart, Hədiyyə qutusu), "Kateqoriya" select (`categoryId`, tree indented), "Brend" select (`brandId`), checkbox "İngilis tərcüməsi yoxdur" (`missingEn=true`), "Sıralama" select (`-updatedAt` "Son yenilənənlər", `name` "Ada görə"), "Filtrləri təmizlə". Selecting any filter applies at once; result count in `role="status"`: "{n} məhsul" (the list is paged, so the count is the loaded count with "və daha çoxu" when `nextCursor` exists).
- Table columns: Ad (link to editor; fallback "(adsız)" when `name` is null), SKU count "Variant" (`variantCount`), Qiymət (`priceFromMinor`-`priceToMinor`, one value when equal, "-" when null), Status chip, Brend (name resolved from the brand list loaded once), Keçid (`.mono`, `slug`), "EN" chip text "EN yoxdur" when `hasEn` is false, Yeniləndi. Row actions: "Redaktə et" (the name link). No inline delete in the list (delete lives in the editor).
- Pagination: "Daha çox yüklə" button under the table (cursor `nextCursor`); focus stays on the button, new rows announced "{n} yeni sətir yükləndi." Never infinite scroll.
- Narrow: 1024+ all columns; 768-1023 hide Keçid, Yeniləndi; <768 stacked cards: Ad, Status chip, Qiymət, Variant count; filters collapse behind a "Filtrlər" disclosure button (`aria-expanded`) that shows an active-filter count "Filtrlər (2)".
- States: loading `LoadingRows rows=6`; empty first use "Hələ məhsul yoxdur." + "İlk məhsulu yaradın, sonra variant və şəkil əlavə edin." + "Yeni məhsul"; filter empty "Heç nə tapılmadı." + "Filtrləri təmizlə"; error `ErrorState`; forbidden; read-only (no "Yeni məhsul").

### 3.2 Create (`/admin/mehsullar/yeni`), POST `/admin/products`
A short form, only what create accepts, so the first save is quick; variants and media come after (the product exists as `draft`).
1. "Ad (Azərbaycanca)" `translations.az.name`, required, max 160.
2. "Keçid (slug)" optional, hint "Boş buraxsanız addan yaradılır.", pattern per contract.
3. "Üst kateqoriya": "Əsas kateqoriya" `primaryCategoryId` (native select of the tree; must also belong to chosen categories, the UI auto-adds it) and "Digər kateqoriyalar" `categoryIds` (checkbox group, max 20; "Ən çox 20 kateqoriya." at the limit).
4. "Brend" `brandId` select with first option "Brendsiz".
5. Checkboxes in a `fieldset` "Satış parametrləri": "Hədiyyə qutusuna əlavə oluna bilər" `boxEligible`, "Ayrıca satılır" `soldSeparately`, "Seçilmiş məhsul" `featured`.
6. `LocaleFields` English group (name, slug, description, SEO).
7. "Yadda saxla" (primary), "Ləğv et". After success: route to `/admin/mehsullar/{id}`, focus on the h1, status "Məhsul qaralama kimi yaradıldı. İndi variant və şəkil əlavə edin."

Description and SEO fields are on the edit page (3.3) to keep create short; create still accepts them, but the form does not ask.

### 3.3 Editor (`/admin/mehsullar/{id}`), GET one (ETag), PATCH (If-Match)
Page frame: h1 = product name, status chip beside it, "Geri" link to the list, sticky action bar at 320/375 with Save + status actions menu. Sections as `h2` landmarks in this order (this is the Tab order, and on desktop a section nav `nav aria-label="Bölmələr"` of in-page anchors sits at the left from 1024):

1. Əsas məlumat: az name (160), slug (see rule below), description (10000, multiline), SEO title (70), SEO description (200) under an "SEO" disclosure; English group per catalog 0.4.
2. Təsnifat: primary category, other categories, brand, `boxEligible`, `soldSeparately`, `featured`.
3. Atributlar: one control per attribute (see 3.4).
4. Şəkillər (section 5).
5. Variantlar (section 4).
6. Status və dərc (section 3.5).
7. Faktiki vəziyyət (read-only `.defs`): `effective.isRestricted` "Yaş məhdudiyyəti: bəli/xeyr", `effective.salesEnabled` "Satış açıqdır: bəli/xeyr", qiymət aralığı, `publishedAt`, created, updated. Hint: "Məhdudiyyət kateqoriyalardan hesablanır."

One Save button persists sections 1-4 together (`PATCH`); variants save on their own (own requests). PATCH sends only changed keys; `categoryIds` and `media` replace the whole set, so when either changed the form sends the full current list (the UI never sends a partial list). An unchanged form shows "Dəyişiklik yoxdur." and makes no call.

Slug rule: on a `published` product the az slug and the az name row cannot be removed or have the slug edited (422). The slug field is then a read-only `.mono` text with the note "Dərc olunmuş məhsulun keçidi dəyişdirilə bilməz. Əvvəlcə dərci geri çəkin." A 422 on those pointers shows the same text inline.

Category change warning: when the change would lift the effective restriction (all restricted categories removed), show before save the `.notice` "Bu dəyişiklik məhsulun yaş məhdudiyyətini aradan qaldırır. Təsdiq üçün doğrulama kodu istənəcək." The UI does not pre-ask TOTP (catalog 0.3); the PATCH goes through `useStepUp()`; 403 `forbidden` shows "Bu dəyişiklik üçün dərc etmə icazəsi lazımdır." and keeps input; TOTP cancel shows "Bu əməliyyat üçün iki addımlı doğrulama lazımdır." Adding restriction needs only `catalog.write` and shows no notice.

412 on save: `ConflictBanner` per catalog 0.5, with the extra rule that changed server values of replace-set fields (categories, media, attributes) show "Serverdə dəyişib." and the user chooses between "Dəyişikliklərimi tətbiq et" (re-sends the user's changed keys against the new version) and "Yeni versiyanı göstər".

Unsaved guard per catalog 0.6 on route leave, Escape on dialogs, browser reload (`beforeunload` only while dirty).

### 3.4 Attribute values (section 3 of the editor)
Attributes are loaded from GET `/admin/attributes`. The product body is `attributeValues: { [attributeId]: value | null }` with replace-set per key. One row per attribute, ordered by attribute `position`, then name; each is a `fieldset`/`label` pair:

| Type | Control | Body | Limit / error |
|---|---|---|---|
| `single_select` | native `select` with "Seçilməyib" first | `{ optionIds: [id] }`; "Seçilməyib" sends `null` | variant-axis attributes show the hint "Bu atribut variantlarda seçilir." and are read-only here (values live on variants, 4.3) |
| `multi_select` | checkbox group in `fieldset` | `{ optionIds: [...] }` (1-50); none checked sends `null` | "Ən çox 50 seçim." |
| `number` | `inputmode="decimal"` with unit suffix from `unit` | `{ number }` finite, |x| <= 1e12; empty sends `null` | "Rəqəm düzgün deyil." |
| `boolean` | three-state `select` "Seçilməyib / Bəli / Xeyr" | `{ boolean }` | none |
| `text` | az input (500) + English input (500, optional, `lang="en"`) | `{ text: { az, en } }`; empty az with filled en is invalid | "Azərbaycanca mətn vacibdir." |

A "Sil" is represented by the empty option (sends `null`), not a separate button. More than 100 keys is impossible by UI (the server returns 422 `too_many`: summary "Çox sayda atribut dəyəri."). A server 422 on a value pointer maps to the row by attribute id: "Bu atribut üçün dəyər düzgün deyil."

### 3.5 Publish, unpublish, archive and delete (status block)
Status block shows the chip, `publishedAt` when set, and the allowed actions as real buttons (only with `catalog.publish`; delete needs `catalog.write`):

| Current | Actions | Endpoint |
|---|---|---|
| `draft` | "Dərc et" (primary), "Sil" (`.danger`) | POST `/publish`, DELETE |
| `published` | "Dərci geri çək" (secondary), "Arxivlə" (secondary) | POST `/unpublish`, POST `/archive` |
| `archived` | "Qaralamaya qaytar" (secondary) | POST `/unpublish` (archived -> draft) |

**Dirty form first.** All lifecycle POSTs act on the saved aggregate. If the form is dirty, the action button first shows the small modal "Yadda saxlanmamış dəyişikliklər var" with "Yadda saxla və davam et" (primary), "Dəyişiklik olmadan davam et", "Ləğv et" (default focus on "Ləğv et"). Reason: publish checks the saved data, not what is typed.

**Dərc et flow.**
1. Click opens modal "Məhsulu dərc et": "{ad} saytda görünəcək. Dərc üçün: Azərbaycanca ad və keçid, əsas kateqoriya, ən azı bir aktiv variant, ən azı bir şəkil (Azərbaycanca alt mətnlə)." Buttons "Ləğv et" (default focus) and "Dərc et". Busy disables both, status "Dərc olunur…".
2. The call goes through `useStepUp()` with `If-Match` = product version. The dialog "Doğrulama" opens only on 401 `two-factor-required`; on success the same request is retried once. Cancel returns to the publish modal with the inline message "Bu əməliyyat üçün iki addımlı doğrulama lazımdır." and the button re-enabled.
3. Success: modal closes, chip updates, status "Məhsul dərc olundu." (`role="status"`), focus goes to the "Dərci geri çək" button.
4. **422 `validation` with `errors[]`** (one entry per missing requirement): the modal stays open and shows a `role="alert"` checklist titled "Dərc üçün çatışmayanlar:" with one list item per error; each item is a link that closes the modal and focuses the relevant section. Mapping (by `pointer`; the exact pointer strings come from the API, the UI maps by suffix and falls back to the generic line):

   | Missing | Message | Link target |
   |---|---|---|
   | az name | "Azərbaycanca ad yoxdur." | Əsas məlumat, name |
   | az slug | "Azərbaycanca keçid yoxdur." | Əsas məlumat, slug |
   | primary category | "Əsas kateqoriya seçilməyib." | Təsnifat, primary category |
   | active variant | "Ən azı bir aktiv variant lazımdır." | Variantlar |
   | image with az alt | "Ən azı bir şəkil və onun Azərbaycanca alt mətni lazımdır." | Şəkillər |
   | other | "Göndərilən məlumat düzgün deyil." | none |

   The checklist is also shown inline (not only in the modal) after the modal closes, as a `.notice` at the top of the Status block, until the user changes data.
5. 409 `invalid-state-transition` (the deferred database backstop): "Məhsul dərc oluna bilmədi: vəziyyət dəyişib. Səhifəni yeniləyin." with a "Yenilə" button that reloads the aggregate.
6. 412: `ConflictBanner` (catalog 0.5), modal closed, nothing changed.
7. 403 `forbidden`: "Bu əməliyyat üçün icazəniz yoxdur."

**Dərci geri çək / Arxivlə / Qaralamaya qaytar.** Each opens a confirm modal (default focus on the safe button):
- Unpublish: "Məhsul saytdan gizlədiləcək və qaralamaya qayıdacaq." ("Dərci geri çək").
- Archive: "{ad} arxivlənəcək və saytda görünməyəcək. Qaralamaya qaytara bilərsiniz." ("Arxivlə").
- Restore: "{ad} qaralamaya qaytarılacaq." ("Qaralamaya qaytar").
Same step-up behaviour, 412 and 403 handling as above. 409 `invalid-state-transition`: "Bu keçid mümkün deyil. Səhifəni yeniləyin." Success status: "Məhsul qaralamaya qaytarıldı." / "Məhsul arxivləndi."

**Sil** (draft only): modal "Məhsulu sil": "{ad} silinəcək. Bu əməliyyat geri qaytarılmır." 409 `invalid-state-transition` -> "Yalnız qaralama məhsulu silmək olar." 409 `in-use` -> "Bu məhsulun stok tarixçəsi var və silinə bilməz. Əvəzinə arxivləyin." with an "Arxivlə" shortcut button. Success: route to the list, status "Məhsul silindi.", focus h1.

## 4. Variants (editor section 5)

### 4.1 List
A table (`.table`) inside the section: SKU (`.mono`), Oxlar (axis values as "Atribut: seçim" text chips), Qiymət (`priceMinor`, with `compareAtMinor` struck through and labelled "əvvəl: ..."), Çəki (`weightG`, "q"), Status chip (Aktiv/Passiv), Stok (`inventory.available` "{n} mövcud", muted "({onHand} anbarda, {reserved} rezerv)"), Əməliyyatlar (Redaktə et, Sil). A "Variant əlavə et" button above (`catalog.write`). Sorted by `position`. Link "Stoka bax" (to `/admin/stok?q=<sku>`) with `inventory.read`.
- 320/375: each variant is a card: SKU + status on line 1, axes, price, stock, then buttons. No horizontal scroll.
- Position is a plain number in the form (0-100000); no list reorder endpoint, so no drag and no Up/Down here.
- Empty: "Hələ variant yoxdur." + "Məhsulu satmaq üçün ən azı bir aktiv variant lazımdır." + "Variant əlavə et".
- A gift-box variant (no stock row): Stok cell "Stok izlənmir".

### 4.2 Variant form (modal; drawer on <768 with sticky actions), POST/PATCH
Variant POST sends the product `If-Match`; variant PATCH/DELETE send the variant ETag. The product version changes when the variant set changes, so after create/delete refresh the product aggregate.

Fields in order:
1. "SKU" `sku`: required, 2-40, `^[A-Za-z0-9._-]{2,40}$` after trimming. Hint "Hərf, rəqəm, nöqtə, alt xətt və tire; 2-40 simvol." Error pattern: "SKU yalnız latın hərfləri, rəqəmlər, . _ - işarələrindən ibarət olmalıdır (2-40 simvol)." `sku-taken` -> "Bu SKU artıq mövcuddur." (field `sku`).
2. "Qiymət (AZN)" `priceMinor`, required, decimal with 2 places, >= 0. Error: "Qiymət düzgün deyil (0 və ya daha çox, ən çox 2 onluq)."
3. "Köhnə qiymət (AZN)" `compareAtMinor`, optional, clearable. Hint "Endirimi göstərmək üçün: qiymətdən böyük olmalıdır." The server enforces the rule; a 422 on `compareAtMinor` shows "Köhnə qiymət cari qiymətdən böyük olmalıdır."
4. "Çəki (qram)" `weightG`, optional integer 0-100000, clearable. Error "Çəki 0 ilə 100000 arasında tam ədəd olmalıdır."
5. "Mövqe" `position` 0-100000.
6. "Status" `status`: Aktiv / Passiv (select).
7. "Variant oxları": one native `select` per attribute with `isVariantAxis` (from GET `/admin/attributes`), each listing that attribute's options, first option "Seçilməyib". Body `axisValues: { attributeId: optionId }`; on PATCH "Seçilməyib" sends `null` for that key. If the product has no axis attributes in the system: note "Variant oxu olan atribut yoxdur. Atributlar bölməsində 'Variant oxu' işarələnmiş atribut yaradın." with a link to `/admin/atributlar`. More than 10 axes cannot occur in UI (server 422 `too_many`).
8. Actions: "Yadda saxla", "Ləğv et", "Sil" (`.danger`, edit mode, `catalog.write`).

After saving a new variant on a standard product the stock row exists with 0 (server-created). The success status adds: "Variant yaradıldı. Stok 0-dır; stoku Stok bölməsində düzəldin." (link with `inventory.adjust`).

### 4.3 Deactivate and delete rules
- Setting `status` to Passiv on the last active variant of a published product: 409 -> inline "Dərc olunmuş məhsulun son aktiv variantını passiv etmək olmaz. Əvvəlcə dərci geri çəkin."
- "Sil" modal "Variantı sil": "{sku} variantı silinəcək." 409 messages (shown as `role="alert"` in the modal, modal stays open): last variant of a published product -> "Dərc olunmuş məhsulun son variantını silmək olmaz."; stocked or with history (`in-use`) -> "Bu variantın stok və ya sifariş tarixçəsi var. Silmək əvəzinə passiv edin." with a "Passiv et" button that sets `status: inactive`.
- 412 on variant: `ConflictBanner` inside the dialog, data kept, then "Dəyişikliklərimi tətbiq et" re-sends against the reloaded variant version.

## 5. Media (editor section 4, "Şəkillər")

Endpoints: POST `/admin/media` (multipart, `media.write`), GET/PATCH/DELETE `/admin/media/{id}`. Linking is by the product PATCH `media: [ids]` (ordered; position = index; max 30, no duplicates). There is no library (D7), so a media item exists in the UI only after upload in this editor or when already linked.

### 5.1 Upload
- Control: "Şəkil yüklə" button that opens the native file picker (`accept="image/jpeg,image/png,image/webp"`); a drop zone is an enhancement for pointer devices >= 768px (never the only path, WCAG 2.5.7). The drop zone text "Şəkli buraya sürüşdürün və ya düyməyə basın." is real text; it is not a focus stop (the button is).
- After file selection the modal "Şəkil əlavə et" opens (focus on the alt field): preview thumbnail (`alt=""`, decorative here), file name and size "{n} MB", then "Alt mətn (Azərbaycanca)" `altAz` required, max 300, hint "Şəkli görə bilməyən istifadəçi üçün qısa təsvir. 'Şəkil' sözü ilə başlamayın."; "Alt mətn (İngiliscə, könüllü)" `altEn`, 300, `lang="en"`. Actions "Yüklə" (primary), "Ləğv et". Multiple files: one modal per file in a queue "Fayl {i} / {n}"; the user can skip. No batch upload without per-file alt text, because alt is required and publish needs it.
- Client checks before sending (same limits as the contract): type JPEG/PNG/WebP, size <= `MEDIA_MAX_FILE_BYTES` (10 MB), image width >= `MEDIA_MIN_WIDTH` (320 px) and pixels <= `MEDIA_MAX_PIXELS` (40 MP). The server stays the judge; every client check has a server twin:

| Signal | Message |
|---|---|
| wrong type / bad magic bytes (422) | "Yalnız JPEG, PNG və ya WebP şəkil yükləmək olar." |
| over 10 MB (413 or 422) | "Fayl 10 MB-dan böyük ola bilməz." |
| width < 320 | "Şəkil ən azı 320 piksel enində olmalıdır." |
| over 40 MP | "Şəkil çox böyükdür (40 meqapikseldən çox)." |
| `altAz` empty / too long | "Alt mətn vacibdir." / "Ən çox 300 simvol ola bilər." |
| 429 `rate-limited` (D5) | "Çox sayda yükləmə. {n} saniyə sonra yenidən cəhd edin." (from `Retry-After`; "Yüklə" re-enabled after the wait, countdown not announced each second, announced once and at zero) |
| network / 5xx | "Yükləmə alınmadı. Yenidən cəhd edin." with "Yenidən cəhd et", file and alt text kept |

- Progress: determinate bar `role="progressbar"` with `aria-valuenow`, text "Yüklənir… {p}%", and "Emal olunur…" at 100% (processing is synchronous server-side, D5, so this phase can take seconds). Announce start and finish through the polite status only ("Yükləmə başladı." / "Şəkil yükləndi."), not every percent. "Ləğv et" aborts the request; no file is kept.
- On success: the image is appended to the end of the local gallery order (still unsaved) with the status "Şəkil yükləndi. Məhsulda saxlamaq üçün 'Yadda saxla' düyməsinə basın." Linking is not automatic, because link is the product PATCH and the user may be mid-edit. The uploaded asset exists on the server before link; an unlinked upload is acceptable (a sweep job exists, plan D-notes). If the user leaves without saving, the unsaved dialog (catalog 0.6) warns "Yüklənmiş şəkil məhsula bağlanmayıb."

### 5.2 Gallery
- Ordered list (`ol`) of cards, each with: image (the 320 or 640 variant, `srcset` of avif/webp/jpeg from `variants`, `width`/`height` set to avoid shift, `loading="lazy"` below the fold), position badge "{n}", "Əsas şəkil" text label on position 1, alt text (az, truncated to 2 lines with full text on the edit dialog), "EN alt yoxdur" text chip when `alt.en` is null, buttons Yuxarı apar, Aşağı apar, "Alt mətni redaktə et", "Şəkli çıxar", and "Şəkli sil" in the edit dialog only.
- The `<img>` alt equals the az alt text; an item whose alt is still loading shows a skeleton with `aria-busy`. If `GET /admin/media/{id}` fails for one id the card shows "Şəkil yüklənmədi." + "Yenidən cəhd et" and still offers "Şəkli çıxar" (so a broken id can be removed).
- Reorder: staged, exactly catalog 0.7 (buttons Up/Down with names "{alt}: yuxarı apar"; Alt+Arrow shortcuts; live announcement "Şəkil {n}-ci yerə keçirildi (cəmi {m})."; first/last `aria-disabled`; drag only >= 768px, off below). Staged order is part of the product form, saved with the single "Yadda saxla" (PATCH `media: [...]` full list). The reorder bar of catalog 0.7 is replaced by the product's dirty state (the sticky action bar), since saving is the product's. 412 uses the product `ConflictBanner`.
- "Şəkli çıxar" removes the id from the local list (reversible until save: "Çıxarıldı. Geri qaytar." link for the rest of the session on that page) and does not delete the asset.
- Limit: at 30, "Şəkil yüklə" is disabled with "Ən çox 30 şəkil ola bilər."
- Empty: "Hələ şəkil yoxdur." + "Dərc üçün ən azı bir şəkil və onun alt mətni lazımdır." + "Şəkil yüklə".

### 5.3 Alt text edit and media delete
- "Alt mətni redaktə et" opens a modal with the same two alt fields; PATCH `{ alt: { az, en } }`. `en` cleared sends `null`. Last-write-wins (D3): no `If-Match`, no version conflict. If the same user edits in two tabs the later wins; the modal does not warn. Success updates every gallery that shows the asset and announces "Alt mətn saxlanıldı."
- This edit saves immediately and independently of the product form (it is an asset property). The modal says so in the hint: "Bu dəyişiklik dərhal saxlanılır."
- "Şəkli sil" (edit modal, `media.write`) opens "Şəkli sil": "Bu şəkil həmişəlik silinəcək." 409 `in-use` (linked to a product, here or elsewhere) -> `role="alert"` "Şəkil məhsula bağlıdır və silinə bilməz. Əvvəlcə məhsuldan çıxarın və yadda saxlayın." Success removes it from the gallery and, since an unlinked asset was deleted, no product save is needed.

## 6. Inventory

### 6.1 Stock list (`/admin/stok`), GET `/admin/inventory`
- h1 "Stok". Toolbar: search "SKU və ya məhsul axtar" (`q`), checkbox "Yalnız az qalanlar" (`lowStock=true`), "Təmizlə".
- Table (cursor paging with "Daha çox yüklə" as in 3.1): Məhsul (`productName`, link to the product editor; "(adsız)" when null), SKU (`.mono`), Anbarda (`onHand`, `.numeric`), Rezerv (`reserved`), Mövcud (`available`, bold), Hədd (`effectiveLowStockThreshold`; text "{n}" with the note "ümumi" when `lowStockThreshold` is null, "xüsusi" when set), Vəziyyət (text chip "Az qalıb" when `lowStock`, else "Normal"), Yeniləndi, Əməliyyatlar ("Stoku düzəlt" with `inventory.adjust`, "Hərəkətlər").
- Numbers use `tabular-nums`; negative `available` cannot occur, but a value `<= 0` shows "Qalmayıb" instead of "Az qalıb".
- Narrow: 1024+ all; 768-1023 hide Hədd, Yeniləndi; <768 stacked cards: Məhsul + SKU, then three label/value pairs (Anbarda, Rezerv, Mövcud), chip, two buttons.
- States: loading `LoadingRows rows=6`; empty "Hələ stok sətri yoxdur." + "Stok sətirləri standart variant yaradılanda avtomatik yaranır."; filter empty "Heç nə tapılmadı." (+ "Təmizlə", and with `lowStock` "Az qalan məhsul yoxdur."); error `ErrorState`; forbidden; no `inventory.adjust` -> no adjust button.

### 6.2 Adjust dialog, POST `/admin/inventory/{itemId}/adjustments`
Opened from the list row or the product variant row. Modal "Stoku düzəlt" (never dismiss on backdrop; Escape/"Ləğv et" with typed input -> unsaved dialog).
- Header facts (read-only, `.defs`): Məhsul, SKU, Anbarda, Rezerv, Mövcud.
- Fields in order:
  1. "Dəyişiklik" `delta`: integer, may be negative, not 0, |delta| <= `MAX_ADJUSTMENT` (100000). Shown as a number input with `inputmode="numeric"` (type text with pattern so the minus sign works on phones), hint "Artırmaq üçün müsbət (məs. 20), azaltmaq üçün mənfi (məs. -5) ədəd yazın." Two quick buttons "+" and "-" are not added (typing is faster and a button path adds nothing for WCAG).
  2. "Səbəb" `reason`: required, 3-300, multiline short, hint "Məs. 'Yeni partiya qəbul edildi' və ya 'Sayım fərqi'."
  3. Live preview in a `role="status"` (polite, debounced 400 ms): "Yeni qalıq: {onHand + delta} (mövcud: {onHand + delta - reserved})". When the preview would drop below reserved the preview line becomes "Rezervdən az ola bilməz: rezerv {reserved}." and "Düzəlt" is disabled; the server rule stays authoritative.
  4. "Düzəlt" (primary), "Ləğv et".
- Idempotency: one `Idempotency-Key` per dialog session; double-click and retry after network error resend the same key and the same body; editing delta or reason mints a new key. The server's replay returns the same result; the UI treats it as success (no "already done" message).
- Errors:

| Signal | Field | Message |
|---|---|---|
| 422 `delta` zero | delta | "Dəyişiklik 0 ola bilməz." |
| 422 `delta` range / not integer | delta | "Dəyişiklik -100000 ilə 100000 arasında tam ədəd olmalıdır." |
| 422 `reason` short/long/control char | reason | "Səbəb 3-300 simvol olmalıdır." |
| 409 `conflict` + `below-reserved` | delta | "Qalıq rezerv olunmuş miqdardan ({reserved}) az ola bilməz." (the item is reloaded; preview recomputed) |
| 403 `forbidden` | summary | "Bu əməliyyat üçün icazəniz yoxdur." |
| 404 | summary | "Bu stok sətri tapılmadı." (dialog closes the list reloads) |
| network | summary | "Serverlə əlaqə qurula bilmədi." data and key kept |

- No `If-Match` here (deltas commute, D4), so there is no `ConflictBanner`; the displayed counts are refreshed from the item in the response.
- Success: modal closes, row updates, polite status "Stok düzəldildi: {onHand} anbarda, {available} mövcud.", focus returns to the "Stoku düzəlt" button of that row. If the row now leaves the active `lowStock` filter it stays visible until the next refresh so focus is not lost.
- Step-up: not required by the plan for adjustments. If the API ever answers 401 `two-factor-required` the shared `useStepUp()` handles it without a design change.

### 6.3 Movements (drawer), GET `/admin/inventory/{itemId}/movements`
Opened by "Hərəkətlər" (drawer, title "Stok hərəkətləri: {SKU}"; full width <768). Cursor paged (`(at, id)` descending, newest first), "Daha çox yüklə" button.
- Table columns: Tarix (`at`, local date and time), Növ (`type` mapped below), Anbarda dəyişiklik (`deltaOnHand`, signed, text "+20"/"-5", `.numeric`), Rezerv dəyişikliyi (`deltaReserved`), Anbarda sonra (`onHandAfter`), Rezerv sonra (`reservedAfter`), Səbəb (`reason`, "-" when null), İşçi (`staffUserId` resolved to the staff display name when known, else "Sistem" when null).
- `type` is an open string in the contract; known values get labels, unknown values show the raw value so nothing is hidden. Initial mapping (open point 6): `adjustment` -> "Düzəliş", `reserve` -> "Rezerv", `release` -> "Rezervin buraxılması", `sale` -> "Satış", `return` -> "Qaytarma", `receipt` -> "Qəbul".
- Sign is never conveyed by color alone: "+" or "-" is in the text; positive and negative cells share the text color.
- Narrow: stacked cards: Tarix + Növ on line 1, Δ anbar and Δ rezerv on line 2, Səbəb on line 3, "Sonra: {onHandAfter} / {reservedAfter}".
- States: loading `LoadingRows rows=6`; empty "Hələ hərəkət yoxdur." (a new variant has none); error `ErrorState`; forbidden.
- A "Stoku düzəlt" button inside the drawer (with permission) opens 6.2 over it; closing returns focus to the drawer button and refreshes the first page.

## 7. Cross-cutting behavior

### 7.1 Focus order summary
- List: h1 -> primary -> search -> filters -> "Təmizlə" -> table container -> rows (name link) -> "Daha çox yüklə".
- Editor: skip link, h1, "Geri" link, status actions, section nav (>= 1024), Save in sticky bar at the end of the DOM order only on desktop (on mobile the bar is reached after the last section and also by a "Yadda saxla" skip link at the top). Sections in the order of 3.3. On save error the focus goes to the error summary; on success to the status message region then stays on the Save button.
- Variant modal: SKU, qiymət, köhnə qiymət, çəki, mövqe, status, oxlar, Yadda saxla, Ləğv et, Sil. Opener restores focus; on a deleted variant focus goes to the "Variant əlavə et" button.
- Adjust modal: delta, reason, Düzəlt, Ləğv et (default focus on delta).
- Every dialog: `dismissOnBackdrop={false}` (catalog 0.6).

### 7.2 Widths (catalog 0.8 applies; product-specific)
| Width | Product-specific layout |
|---|---|
| 320/375 | filters behind "Filtrlər"; list as cards; editor sections stacked, sticky bottom bar with Yadda saxla + "Status" menu button; gallery 2 columns of cards with Up/Down visible, no drag; variants as cards; all targets 44px; no horizontal scroll at 200% zoom |
| 768 | list table without Keçid/Yeniləndi; editor single column wide; gallery 3 columns; dialogs 36rem; drag enabled |
| 1024 | rail 256px; editor with section nav at left (14rem) and form at `minmax(0, 48rem)`; variants table full |
| 1440 | content max 1440; the form column does not stretch past 48rem, the extra width goes to a read-only side panel with "Faktiki vəziyyət" and status block |

### 7.3 Loading, empty and error recap
- Editor loading: skeleton rows per section (`aria-busy`), h1 placeholder "Yüklənir…". Not found (404): "Bu məhsul tapılmadı." with "Siyahıya qayıt".
- Load failure: `ErrorState` with retry; if the product loads but attributes or media fail, those sections show their own `ErrorState` and Save is disabled only when the missing data would be overwritten (attributes, media replace-sets): "Atributlar yüklənmədi. Yenidən cəhd edin, yoxsa dəyər dəyişdirilə bilməz."
- Session expired (401 `unauthenticated`): same message as catalog states ("Daxil olduqdan sonra yenidən daxil edin."); typed data is not preserved across sign-in.

## 8. Accessibility checklist (additions to catalog section 5)
- 1.1.1: gallery `<img>` alt = az alt text; upload preview `alt=""` because the field next to it carries the meaning.
- 1.3.1/4.1.2: status chips, "Az qalıb", "EN yoxdur" and sign of deltas are text; table headers use `th scope`; the gallery is an `ol`; progress uses `role="progressbar"` with valuenow.
- 1.4.1/1.4.3/1.4.11: text 4.5:1, borders and focus ring 3:1; struck-through compare-at price also has the text "əvvəl:" so strikethrough is not the only cue.
- 1.4.10: reflow at 320 for every screen above; variants and movements stack.
- 2.1.1: file upload, reorder, status actions, adjust all reachable by keyboard; drop zone is optional.
- 2.4.11: sticky bars use `scroll-padding-block-end`; the checklist links scroll the target under the bar.
- 2.5.7: reorder by buttons (catalog 0.7), upload by button. 2.5.8: targets 36px desktop, 44px touch.
- 3.3.1/3.3.3: every server error names the field and the fix; the publish checklist is a list of links.
- 3.3.7: input is preserved on 412, 403, TOTP cancel, rate limit, network failure and 409.
- 4.1.3: one live region per event; upload and publish never announce both a status and an alert.
- Language: `lang="az"` page, `lang="en"` on English inputs and on stored English alt text rendered in the UI.
- Reduced motion: no animated reorder travel, no animated progress shimmer.

## 9. Copy bank (new keys under `admin.catalog.products.*`, `admin.catalog.media.*`, `admin.inventory.*`; `admin.common.*` reused)
Names: Məhsullar, Stok, Variantlar, Şəkillər, Atributlar. Buttons: Yeni məhsul, Variant əlavə et, Şəkil yüklə, Yüklə, Dərc et, Dərci geri çək, Arxivlə, Qaralamaya qaytar, Stoku düzəlt, Hərəkətlər, Düzəlt, Daha çox yüklə, Şəkli çıxar, Alt mətni redaktə et, Şəkli sil, Passiv et, Filtrləri təmizlə. Status chips: Qaralama, Dərc olunub, Arxivlənib, Aktiv, Passiv, Az qalıb, Qalmayıb, Normal, EN yoxdur, Əsas şəkil, Hədiyyə qutusu, Standart. All other strings are inline above and move to `src/messages/az.json`. Money formatting reuses the existing AZN formatter (decimal comma, "12,50 AZN").

## 10. Implementation slices and target files
New files under `src/components/admin/catalog/` (products) and `src/components/admin/inventory/`. Unit tests are co-located; QA owns e2e. Order is strict; each slice verified by tests listed.

| # | Slice | Files | Unit-test scope |
|---|---|---|---|
| F6 | Shared products UI helpers + nav | `sections.ts` (Məhsullar, Stok items), `src/messages/az.json`, route stubs `src/app/admin/(shell)/mehsullar/page.tsx`, `mehsullar/[id]/page.tsx`, `mehsullar/yeni/page.tsx`, `stok/page.tsx`; `catalog/money.ts` (qepik <-> manat parse/format), `catalog/products-api.ts`, `catalog/media-api.ts`, `inventory/inventory-api.ts` (typed `adminFetch`, multipart upload, `Idempotency-Key` header) | money round-trip and rejection of >2 decimals, 10^12 limit; hidden nav without permission; 403 content |
| F7 | Product list | `catalog/ProductsWorkspace.tsx`, `ProductFilters.tsx`, `products-query.ts` (URL <-> query) | URL/query mapping, load-more cursor merge, filter empty state |
| F8 | Product create + editor core (sections 1-3, attributes) | `catalog/ProductCreateForm.tsx`, `ProductEditor.tsx`, `AttributeValuesSection.tsx`, `product-form.ts` (diff -> merge patch, attribute-value body per type, replace-set rules), `product-form.test.ts` | patch only changed keys, full `categoryIds`/`media` when changed, attribute body shapes for all 5 types, `null` removal, 100-key and 20-category limits, primary category auto-included |
| F9 | Variants | `catalog/VariantsSection.tsx`, `VariantDialog.tsx`, `variant-form.ts` | sku trim and pattern, price/compare-at conversion, axis body `null` on clear, version threading (product vs variant ETag), delete/deactivate message mapping |
| F10 | Media: upload, gallery, alt | `catalog/MediaSection.tsx`, `MediaUploadDialog.tsx`, `MediaAltDialog.tsx`, `media-gallery.ts` (order staging, remove/restore, per-id fetch states), `media-upload.ts` (client pre-checks, error map) | client pre-checks vs contract constants, order moves, 30 limit, 429 `Retry-After` countdown, upload error mapping |
| F11 | Lifecycle (publish, unpublish, archive, delete) with step-up | `catalog/ProductStatusBlock.tsx`, `PublishDialog.tsx`, `publish-requirements.ts` (422 `errors[]` -> checklist + targets) | checklist mapping incl. unknown pointer fallback, dirty-form guard, 401 -> step-up retry once, 409/412/403 branches |
| F12 | Inventory list, adjust, movements | `inventory/InventoryWorkspace.tsx`, `AdjustDialog.tsx`, `MovementsDrawer.tsx`, `inventory-math.ts` (preview, below-reserved), `movement-types.ts` | preview math, zero/over-limit validation, idempotency key reuse vs re-mint, unknown movement type fallback |
| F13 | E2E + accessibility pass (QA) | `tests/e2e/admin-products.spec.ts` (Playwright + axe at 320/768/1024) | out of designer scope; keyboard-only create product -> variant -> upload -> publish -> adjust stock |

Backend dependencies: none new, but see open points 1-3.

## 11. Open points for Team Lead (defaults taken here)
1. The exact `pointer` strings of the publish 422 `errors[]` are not in the contract. Default: the UI maps by suffix (`name`, `slug`, `primaryCategoryId`, `variants`, `media`/`alt`) and shows the generic line for unknown pointers. Ask backend to fix the pointer names and add stable `code` values (e.g. `missing-primary-category`) in a follow-up; then `publish-requirements.ts` switches to codes.
2. No `GET /admin/media` list (D7): gallery needs one `GET /admin/media/{id}` per id (up to 30). Default: load in parallel with concurrency 6. A bulk or embedded `alt` in `ProductMediaDto` would remove the N+1; consider an additive change.
3. Unlinked uploads (user uploads, leaves without saving) leave orphans until the sweep job exists. Default: warn in the unsaved dialog.
4. `DELETE /admin/media/{id}` is not offered from a library; delete is reachable only from the edit dialog of an asset the product currently shows. Default accepted.
5. Variant position has no reorder endpoint; kept as a plain number.
6. Movement `type` values are an open string. The label mapping in 6.3 is a guess from the plan; backend should confirm the enum, then add a labelled union.
7. Category/brand/attribute data are loaded with their own list endpoints (full lists, `nextCursor: null`); no search-as-you-type combobox is added. If catalogs grow past a few hundred entries, switch the selects to `react-aria-components` ComboBox.
8. Step-up appears only in: lifting a product's effective restriction (PATCH), publish/unpublish/archive when the server asks. Adjustments never pre-ask TOTP.
9. Mobile editing: allowed for all screens above (forms are long but linear); drag is disabled below 768px, and uploading from a phone camera works through the native file picker.
