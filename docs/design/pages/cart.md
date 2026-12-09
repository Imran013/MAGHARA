# Cart (`/sebet`) and mini-cart

## Layout
- Desktop: two columns: line items (cols 1-8), sticky summary (cols 9-12). Tablet: single column with summary below. Mobile: single column, summary below items, plus a sticky bottom bar with total and "Sifarişi rəsmiləşdir".
- H1 "Səbət" with item count "({n} məhsul)".
- Line item: image 80px (96px desktop), name (link), variant/box add-on text (muted), unit price, quantity stepper, line total (right-aligned, tabular), "Sil" text button (44px target). Gift boxes show a collapsed "Tərkibi" disclosure and card text if any. Custom box shows "Redaktə et" link to builder.
- Promo code: disclosure "Promo kodunuz var?" -> field + "Tətbiq et". Applied state shows chip with code and "Sil"; error "Promo kod etibarsızdır və ya müddəti bitib." (reason from server when known).
- Summary: Ara cəm, Endirim (negative, text "Endirim"), Çatdırılma ("Ödəniş mərhələsində hesablanacaq" or the estimate), Cəmi (lg 700). Primary "Sifarişi rəsmiləşdir"; link "Alış-verişə davam et".

## States
- Empty: H1 "Səbətiniz boşdur" + sentence "Hədiyyə seçməyə başlayın." + buttons "Hədiyyə tap" and "Hədiyyələrə keç".
- Line problems (server revalidation): inline alert in the row: price changed ("Qiymət dəyişib: {old} → {new}" with text not arrows only), stock lower ("Yalnız {n} ədəd qalıb", quantity auto-adjusted), unavailable ("Artıq mövcud deyil", row dimmed, excluded from total, "Sil" shown). CTA disabled while unresolved items exist, with reason line.
- Loading: skeleton rows; quantity change locks the row (`aria-busy`) until the server confirms.
- Quantity removal to 0 via stepper requires using "Sil" (stepper min 1) to avoid accidental delete; after Sil a toast "Silindi" with "Geri qaytar" for 6s.

## Mini-cart drawer (desktop, opens from header and after add)
Right drawer 420px: list (max-height scroll), subtotal, buttons "Səbətə bax" (secondary) and "Sifarişi rəsmiləşdir" (primary). Mobile: header cart icon goes to `/sebet` directly.

## A11y
Totals in `aria-live="polite"`; stepper buttons labelled "Say azalt: {name}" / "Say artır: {name}"; table semantics not required (list of articles), summary as `dl`.
