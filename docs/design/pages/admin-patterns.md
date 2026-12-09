# Admin: list/table pattern and editor pattern (used by every admin area)

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

## List page pattern
Order top to bottom: H1 + primary action; filter bar (search, 1-3 filters, "Təmizlə"); bulk bar (appears when rows selected: "{n} seçilib", actions, "Seçimi ləğv et"); table; pagination (page size 25/50/100). URL holds search, filters, sort, page.
- Table: first column = identity (image 40px + name link), numeric columns right aligned tabular, status chips, last column row menu "Əməliyyatlar". Column sort via header buttons. Sticky header; horizontal scroll with visible edge shadow only when overflowing (container is focusable `tabindex=0` with label).
- Responsive: >=1024 full table; 768-1023 hide low-priority columns (priority set per table, available in column menu); <768 stacked rows with label/value.
- States: loading skeleton 8 rows; empty first-use ("Hələ məhsul yoxdur." + primary "Yeni məhsul"); empty filtered ("Heç nə tapılmadı." + "Filtrləri təmizlə"); error with retry; permission-denied.
- Destructive actions: confirm dialog naming the item; bulk delete shows count; soft-delete/archive preferred ("Arxivə at").

## Editor page pattern
- Header: breadcrumb, H1 (item name or "Yeni ..."), status chip (Qaralama, Dərc olunub, Arxiv), actions: "Yadda saxla" (primary), "Dərc et" when relevant, overflow menu (Dublikat, Arxivə at).
- Body: >=1024 two columns (main sections 8 cols, side panel 4 cols sticky: status, visibility, dates, history link). Below 1024 single column; side panel content moves to top (status) and bottom (history). Mobile: sticky bottom action bar.
- Sections are headings with anchors; an in-page jump list (sticky on desktop) for long editors.
- Validation: errors inline plus a summary at the top ("{n} xəta var. Düzəldin və yenidən saxlayın."), focus to the summary. Server errors map to fields.
- Unsaved changes: leaving prompts dialog "Yadda saxlanmamış dəyişikliklər var" with "Yadda saxla", "Ataraq çıx", "Qal".
- Optimistic concurrency: if another user changed the record, dialog "Bu qeyd başqa istifadəçi tərəfindən dəyişdirilib" with "Yenilə" and "Fərqlərə bax".
- Save feedback: toast "Yadda saxlanıldı"; failed: inline alert.
- Every editor shows a "Dəyişiklik tarixçəsi" link to the audit entries for the record.

## Copy bank (admin)
Yeni, Redaktə et, Yadda saxla, Ləğv et, Sil, Arxivə at, Dərc et, Qaralama, Aktiv, Deaktiv, Axtar, Filtrlər, Təmizlə, Seçilib, Əməliyyatlar, Heç nə tapılmadı, Yüklənir, Təsdiq et, Geri.
