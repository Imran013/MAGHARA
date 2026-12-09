# Custom gift box builder (`/oz-qutunu-yarat`)

Box types, capacities, eligible items, add-ons, and prices are admin data. The page works with 1-12 box types and any number of eligible categories.

## Structure
Three regions: **Picker** (what you can add), **Stage** (your box), **Summary** (price and action). Revision 2: everything dark; Stage on the deep surface, Picker on base. The capacity glyph is the gable pentagon with one square per slot (replaces the arch silhouette).

### Step 0: box choice (first load, or "Qutunu dəyiş")
Radio cards in the grid (2 on mobile, 3-4 desktop): box name, dimensions, capacity "{n} yer", price. Selecting reveals the builder (does not navigate away).

### Desktop >=1024
Grid 3 columns: Picker (cols 1-7, scroll within page), Stage + Summary column (cols 8-12, sticky). Stage shows an arched box silhouette (3:4) at the top and below it the **strata**: a vertical list of layers:
1. Qutu (base) - 2px rule beneath.
2. Məhsullar - one row per item (thumbnail 48px, name, quantity, size in "yer", Up/Down, Sil), 1px hairlines between rows.
3. Kart (message, optional).
Capacity meter above the strata: "3 / 5 yer" with a 4px bar (`role="meter"`).
Summary: itemised lines (box, items, add-ons), total, primary "Səbətə at", tertiary "Sıfırla".

### Tablet 640-1023
Picker full width; Stage as a right-side drawer opened by a sticky bar button "Qutum ({n})". Summary inside drawer.

### Mobile
Stage collapsed into a sticky bottom bar: capacity text, total, and button "Qutuma bax" (opens bottom sheet containing strata and summary); primary "Səbətə at" inside the sheet and in the bar when capacity is valid. Picker below the box choice.

## Picker
MG-031: tabs list 8 categories plus "Hamısı" (İçkilər, Siqarlar behind the 18+ dialog), and the picker has a brand (multi-select, searchable above 8) and price (min/max + presets) filter: side rail from 80rem, bottom sheet below. Details in `components.md` (MG-031 additions).
Category tabs (data-driven, scrollable on mobile, APG tabs), search field within eligible items, product rows/cards compact (image 1:1, name, price, "{n} yer", button "Əlavə et" 44px). Items already in the box show quantity stepper. Disabled items: out of stock ("Stokda yoxdur") or does not fit ("Yer çatmır") with text reason, not just greyed.

## Rules and feedback
- Add: item moves into its layer (360ms) and meter updates; announce "{name} əlavə olundu. 4 / 5 yer."
- Over capacity: add is blocked; message "Qutuda kifayət qədər yer yoxdur."
- Minimum items (if the box type requires): Summary CTA disabled with reason line "Ən azı {n} məhsul əlavə edin."
- Reorder uses Up/Down buttons only (no drag required).
- Draft is saved locally and restored; "Sıfırla" asks confirmation dialog.
- On add-to-cart the server recalculates; if price/stock changed, inline alert lists changes and the user confirms.

## States
Loading skeleton for picker; no eligible items: "Bu qutu üçün məhsul tapılmadı." ; error retry; empty box: stage shows an outline arch plus text "Qutunuz boşdur. Soldan məhsul seçin." (mobile: "Aşağıdan").

## A11y
Tab order: box choice -> picker tabs -> items -> summary. Live region for count/price. All changes possible by keyboard and without drag.
