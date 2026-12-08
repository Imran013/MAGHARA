# Account (`/hesab/*`) and order tracking (`/sifaris-izle`)

## Shell
Desktop: left nav 240px (Ümumi baxış, Sifarişlər, Ünvanlar, Profil, Şifrə, Çıxış) + content. Tablet/mobile: nav becomes a horizontal scrollable list of links under the H1 (current item `aria-current`). H1 changes per page.

## Overview (`/hesab`)
Greeting "Salam, {ad}" (no exclamation). Last order card (number, date, status chip, total, "Ətraflı"), default address, buttons "Yeni sifariş" -> catalog. Empty: "Hələ sifarişiniz yoxdur." + "Hədiyyə tap".

## Orders list (`/hesab/sifarisler`)
Desktop table: Sifariş №, Tarix, Status (chip), Cəmi, link. Mobile: stacked rows. Filter by status (select), pagination 10/page. Empty and error states as pattern.

## Order detail (`/hesab/sifarisler/{orderNo}`)
- Header: "Sifariş №{no}", date, status chip, payment status chip ("Ödənilib", "Gözlənilir", "Alınmadı", "Qaytarılıb").
- Timeline (vertical `ol`): Qəbul edildi -> Hazırlanır -> Çatdırılmaya verildi -> Çatdırıldı; current step marked with text "Hazırkı mərhələ", dates under completed steps; cancelled/returned variant ends the list with the terminal status. Courier/tracking number and link if admin enters one.
- Items (with box contents disclosure), delivery address and method, totals, card message, invoice link if business enables.
- Actions (only when allowed by status/policy `[[policy]]`): "Sifarişi ləğv et" (confirm dialog), "Yenidən sifariş ver" (adds available items to cart).

## Addresses (`/hesab/unvanlar`)
List of address cards (rectangular, 1px border) with "Əsas ünvan" marker text, "Redaktə et", "Sil" (confirm). "Yeni ünvan" opens a form dialog (same fields as checkout). Limit and empty state "Ünvan əlavə edilməyib."

## Profile and password
Profile form: Ad, Soyad, E-poçt (change requires verification, helper text), Telefon; "Yadda saxla" with toast "Yadda saxlanıldı". Password: Cari şifrə, Yeni şifrə, Təkrar; "Şifrəni dəyiş". Danger zone "Hesabı sil" only if the business/legal requires; confirm dialog with password re-entry (security-engineer).

## Guest tracking (`/sifaris-izle`)
Form: Sifariş nömrəsi, E-poçt və ya telefon; "Statusu göstər". Result shows the same timeline without personal details beyond city and masked name. Error: "Məlumatlar uyğun gəlmir. Sifariş nömrəsini və e-poçtu yoxlayın." (generic).

## A11y
Status always text plus marker; timeline is a list with `aria-current="step"` on current; confirm dialogs name the object.
