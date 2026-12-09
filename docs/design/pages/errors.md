> Visual language superseded by revision 2 — see brand.md and cave-geometry.md.

# Error pages (404, 500, offline/maintenance)

Dark surface, centred (the only centred pages besides single-line empties). Full header and footer retained for 404; 500 uses a minimal header so it works if data fails.

## 404
- Large arch outline (stone-500 line, 3:4, 280px wide desktop / 200px mobile) with a closed-door detail optional; no humour at the buyer's expense.
- H1 (3xl): "Səhifə tapılmadı". Text: "Axtardığınız ünvan mövcud deyil və ya köçürülüb."
- Actions: search field, buttons "Ana səhifə" (primary) and "Hədiyyələr" (secondary); links to top categories (data-driven, max 4).
- Status 404 returned; `noindex`.

## 500
- H1 "Xəta baş verdi"; text "Səhifəni yükləmək mümkün olmadı. Bir neçə saniyədən sonra yenidən cəhd edin." Buttons "Yenidən cəhd et" and "Ana səhifə". Show a reference code (request id) in muted text "Kod: {id}" for support. Never show stack traces.

## Maintenance (503)
H1 "Texniki işlər gedir", text "Sayt qısa müddətə əlçatan deyil." with `[[expected return time]]` placeholder and contact details.

## Inline error pattern (non-page)
Region-level failure: alert with title (what failed), one sentence (what to do), "Yenidən cəhd et" button.

## A11y
H1 receives focus on load; contrast per dark pairs; illustration `aria-hidden`.
