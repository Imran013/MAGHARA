# Admin: content, users and roles, audit log, settings

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

## Content (`/admin/kontent`)
Tabs: Ana səhifə, Səhifələr, Naviqasiya, Sayt məlumatları.
- **Ana səhifə (block editor)**: left list of blocks (Hero, Kəşf, Kateqoriyalar, Qutular, Xüsusi qutu, Məhsul rəfi, Faktlar, Redaktə bloku) with show/hide switch, grip + Up/Down, status; right: block form (fields per block: texts, link, image with required alt, collection pickers; character limits shown; hero headline 80 chars). Live preview pane (iframe) on >=1280, "Önbaxış" button below. States: Qaralama / Dərc olunub; "Dərc et" confirms; version restore not required (audit shows prior values).
- **Səhifələr**: list of info/legal pages (title, slug, status, updated), editor with limited rich text, SEO fields, publish toggle. Legal pages show last-updated date field.
- **Naviqasiya**: edit footer link groups and featured header links (order, label, target); category menu is automatic.
- **Sayt məlumatları**: store name, contact phone/e-mail/address/hours, social links, delivery facts block texts (feeds homepage facts and footer).
Mobile: read-only with message.

## Users and roles
**Users** (`/admin/istifadeciler`): list Ad, E-poçt, Rol, Son giriş, Status. "Dəvət et" dialog (e-mail, role) sends invite; "Deaktiv et" (cannot deactivate self or last owner-role user: explained). Detail: role select, status, sessions list with "Sessiyaları bağla", 2FA status/reset (permission).
**Roles** (`/admin/rollar`): role list with user counts; editor: name, description, **permission matrix** (rows: areas from IA §3; columns: Bax, Yarat, Redaktə et, Sil, plus special rows like "Geri ödəmə", "Müştəri şəxsi məlumatı"). Row and column select-all; dependent permissions auto-checked with note (Redaktə requires Bax). Before saving shows "Təsirlənən istifadəçi: {n}". Built-in "Sahib" role immutable. Changes audited.
Matrix a11y: table with row/column headers, checkboxes labelled "{area}: {action}", horizontal scroll container labelled.

## Audit log (`/admin/audit`)
Read-only table: Tarix/saat, İstifadəçi, Əməliyyat (Yaratdı, Dəyişdi, Sildi, Giriş, Uğursuz giriş, Status dəyişdi, Geri ödəmə, İcazə dəyişdi...), Obyekt (type + link/id), IP (if policy allows). Filters: user, action, object type, date range; search by object id. Row opens a side drawer: metadata and **diff** (field, əvvəl, sonra; changed marked with text "dəyişdi"); secrets and personal fields masked. Export disabled unless implemented. No edit/delete controls anywhere. Pagination only (no infinite scroll). Empty: "Seçilmiş filtrlərə uyğun qeyd yoxdur."

## Settings (`/admin/ayarlar`)
Sections as list-detail: Çatdırılma (zones, methods, fees, slots, cut-off times), Ödəniş (provider mode shown as "Test rejimi" / "Canlı", enabled methods; credentials never displayed or editable in UI: "Gizli açarlar server mühitində saxlanılır"), Bildirişlər (e-mail templates text), Mağaza (currency AZN read-only, tax display), Stok (low-stock default). Every save audited; dangerous toggles (switching payment to live) need a confirm dialog with typed phrase and are permission-gated.
