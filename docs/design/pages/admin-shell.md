# Admin: shell, sign-in, dashboard

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

Admin is a tool: light stone surface, dark left rail, 14-16px text, 36px controls (44px on touch), same tokens. Supported: desktop and tablet >=768 full; mobile (<768) supports reading lists, order status changes, and stock edits; heavy editors (box composition, permission matrix, homepage blocks) show "Bu bölmə üçün daha geniş ekran lazımdır." with the read-only view.

## Sign-in (`/admin/giris`)
Centred 400px form on dark surface: wordmark, "İdarəetmə paneli", E-poçt, Şifrə, "Daxil ol". 2FA step if enabled: "Doğrulama kodu", "Təsdiq et". Errors generic. No "remember me" unless security approves. Session expiry warning dialog 2 minutes before: "Sessiyanın müddəti bitir" with "Sessiyanı uzat" / "Çıxış".

## Shell
- Desktop >=1024: left rail 256px (dark; groups from IA §3, group headings sentence-case sm muted, items 40px, current item has 3px ember bar + `aria-current`), collapsible to 64px (icons + tooltips + accessible names). Top bar 56px: page title area (breadcrumb), environment badge in non-production ("Test mühiti"), user menu (Profil, Çıxış).
- Tablet 768-1023: rail collapsed by default, expands as overlay drawer.
- Mobile: top bar with menu button; rail as full drawer.
- Content: padding 24px, max 1440, H1 (xl) with primary page action right-aligned ("Yeni məhsul").
- Items hidden when permission missing; direct URL without permission shows "Bu bölməyə giriş icazəniz yoxdur." (403).
- Skip link and landmarks (`nav`, `main`).

## Dashboard (`/admin`) — real metrics only
Every number is computed from database records for a selectable period (Bu gün, 7 gün, 30 gün, Bu ay, Xüsusi) and compared with the previous equal period.
Layout (desktop): row of 4 metric tiles, then a wide chart (sales over time) and a side list, then two tables.
1. Tiles: Satış (paid orders total, AZN), Sifarişlər (count), Orta sifariş dəyəri, Yeni müştərilər. Each shows value, period, delta (text "+12 %" with up/down icon; sign in text).
2. Chart: "Satış dinamikası" line/bar by day; table alternative toggle "Cədvəl kimi göstər"; y-axis in AZN; tooltips keyboard accessible.
3. "Diqqət tələb edir" list: orders awaiting processing, payments pending/failed, low stock items (threshold from settings), each link to the filtered list. Counts are queries; hidden when zero with text "Hazırda heç nə yoxdur."
4. "Ən çox satılan məhsullar" (top 5 by units in period) and "Son sifarişlər" (5 latest).
Tablet: tiles 2x2, chart full width, lists stacked. Mobile: tiles one column or 2 columns of compact tiles, chart simplified (fewer ticks), lists stacked.
States: no data -> "Seçilmiş dövr üçün məlumat yoxdur." (no zeros dressed as insight); loading skeleton tiles; error per widget with retry. No sparkline decoration, no unlabeled figures, no mock numbers. Export CSV for tables (button) only if backend implements.
