# Checkout (`/sifaris`, `/sifaris/catdirilma`, `/sifaris/odenis`, `/sifaris/tesdiq/{orderNo}`)

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

Minimal chrome: simplified header (wordmark, "Təhlükəsiz ödəniş" text with lock icon, link back to cart), no mega menu, no footer promotions; footer reduced to legal and help links. Light surface, `--mg-container-narrow` for forms.

## Layout
- Desktop >=1024: form column (cols 1-7) with the three steps as sections; sticky order summary (cols 9-12). Completed steps collapse to a summary row with "Dəyiş" button.
- Tablet: single column, summary collapsed at top ("Sifarişin xülasəsi · {total}") expandable.
- Mobile: one step per screen; progress `ol` shows "1 Əlaqə · 2 Çatdırılma · 3 Ödəniş" (numbers meaningful: a real sequence); collapsed summary at top; sticky bottom primary button.
- Step change moves focus to the step H2; URL updates; browser back works.

## Step 1: Əlaqə
Fields: E-poçt (required, `type=email`, autocomplete email), Telefon (required, `type=tel`, pattern hint "+994 XX XXX XX XX"). For guests: link "Hesabınız var? Daxil olun". Checkbox "Yeni xəbərlər almaq istəyirəm" is unchecked by default and optional. Button "Davam et".

## Step 2: Çatdırılma
- Address: Ad, Soyad, Telefon (prefilled), Şəhər (select from config), Rayon/ərazi, Ünvan (street, house, apartment), Qeyd (könüllü). Signed-in users: saved addresses as radio cards plus "Yeni ünvan".
- "Hədiyyə başqasına çatdırılır" switch: reveals recipient name/phone fields; checkbox "Qiymət göstərilməsin".
- Delivery method (radio cards from config; each: name, price, estimate) and date/time slot (radio group; unavailable slots disabled with reason). All values `[[from admin delivery config]]`.
- Card message textarea if not already set on boxes (max 200, counter).
- Button "Ödənişə keç".

## Step 3: Ödəniş
- Payment methods from config (radio cards). While provider is sandbox: pinned warning alert "Test rejimi: real ödəniş aparılmır." and card form is the provider's hosted/test flow (no card numbers stored or typed into our own fields; security-engineer to confirm).
- Summary: items, discount, delivery, total; promo field (if not applied); required checkbox "İstifadə şərtləri və məxfilik siyasəti ilə razıyam" with links.
- Primary "Sifariş ver" (label may include total: "Sifariş ver · {total}").
- Click -> button loading, form `inert`, live region "Ödəniş yoxlanılır…". Idempotent submit.

## Result states (full page, focus on H1)
| State | H1 | Body | Actions |
|---|---|---|---|
| Success | "Sifarişiniz qəbul edildi" | order no., e-mail sent notice, delivery summary, items | "Sifarişi izlə", "Alış-verişə davam et", (guest) "Hesab yarat" (prefilled e-mail, password only) |
| Failed | "Ödəniş alınmadı" | reason if known; "Məbləğ hesabınızdan çıxılıbsa, avtomatik qaytarılacaq" ONLY if business confirms, else omit | "Yenidən cəhd et", "Başqa üsul seç" |
| Cancelled | "Ödəniş ləğv edildi" | cart preserved | "Ödənişə qayıt" |
| Pending | "Ödəniş təsdiqi gözlənilir" | do not pay again; order status link; e-mail follows | "Sifariş statusu" |
| Unknown/timeout | "Nəticə hələ məlum deyil" | check status page; do not pay twice | "Statusu yoxla" (polling with backoff) |
| Stock lost between steps | alert in step 2/3 | which item, adjusted totals | "Səbətə qayıt" |

## Validation
Inline on blur and on submit; error summary at top (`role="alert"`, focused) with links; messages: "E-poçt ünvanını daxil edin.", "E-poçt ünvanı düzgün formatda deyil.", "Telefon nömrəsini daxil edin.", "Telefon nömrəsi düzgün formatda deyil.", "Ünvanı daxil edin.", "Çatdırılma üsulunu seçin.", "Şərtlərlə razılıq vacibdir." Data entered persists across steps (no redundant entry).

## A11y
No time limits; no CAPTCHA-style cognitive tests; autofill attributes; payment provider iframe titled; totals live region.
