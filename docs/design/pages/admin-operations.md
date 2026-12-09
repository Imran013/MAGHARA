# Admin: orders, customers, promotions

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

## Orders (`/admin/sifarisler`)
List columns: № , Tarix, Müştəri, Məbləğ, Ödəniş statusu (chip), Çatdırılma statusu (chip), Çatdırılma tarixi/slot. Filters: ödəniş statusu, çatdırılma statusu, tarix aralığı, çatdırılma tarixi, axtarış (№, ad, telefon, e-poçt). Quick tabs with counts: Hamısı, Yeni, Hazırlanır, Çatdırılmada, Problemli. Default sort: newest. Bulk: change delivery status (valid transitions only), print packing slips (if backend provides).
Detail (`/admin/sifarisler/{id}`): 2 columns (>=1024). Main: items (box contents expanded, card message highlighted in a bordered block with "Kart mətni" label), totals breakdown, payment block (provider, transaction ref, status, history), delivery block (address, method, slot, courier, tracking no. input). Side: status controls, customer link, notes (internal, timestamped), **timeline** merging status changes and audit entries (who/when).
Status changes: select showing only allowed next states; irreversible ones (Ləğv et, Geri qaytar) open a confirm dialog with reason field (required). Payment refund: dialog with amount (max remaining), reason, shows provider result; no action offered in sandbox beyond simulated labels ("Test əməliyyatı").
States: sandbox payments display a "Test" chip; failed payment shows provider message. Mobile: detail single column; status change available.

## Customers (`/admin/musteriler`)
List: Ad, E-poçt, Telefon, Sifariş sayı, Ümumi xərc, Qeydiyyat tarixi, Status. Search by name/e-mail/phone. Detail: profile, addresses, order list, notes, account status (Aktiv/Bloklanıb with reason), "Parol sıfırlama linki göndər". Personal data fields visible according to permission; viewing sensitive fields is audited (note "Baxış qeyd olunur" near the section). Guests appear as "Qonaq" with order-derived data. Deletion/anonymisation follows legal policy `[[owner decision]]`; UI shows "Anonimləşdir" with confirm only if implemented.

## Promotions (`/admin/kampaniyalar`)
List: Ad, Tip, Dəyər, Kod, Tarix aralığı, İstifadə (used / limit), Status (Planlaşdırılıb, Aktiv, Bitib, Deaktiv).
Editor:
1. **Əsas**: Ad, Daxili qeyd, Tip (Faiz endirimi, Sabit məbləğ, Pulsuz çatdırılma), Dəyər (suffix % or ₼ by type), Mənbə (Avtomatik / Promo kod) with code field (uppercase Latin letters and digits only, uniqueness check, "Generasiya et").
2. **Əhatə**: all store / categories / products / gift boxes (multi-pickers with exclusion list), minimum cart amount.
3. **Məhdudiyyətlər**: start/end date-time (timezone shown), total usage limit, per-customer limit, combinable with others (switch).
4. **Önbaxış**: read-only summary sentence ("20 % endirim: Kateqoriya X, 01.12–31.12.") and the count of affected products; sample calculation using a real product.
Activate toggle disabled until valid. Overlapping automatic campaigns show a conflict alert naming them. Usage stats real counts only.
