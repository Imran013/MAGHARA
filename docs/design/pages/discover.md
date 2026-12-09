# Guided gift discovery (`/hediyye-tap`)

> Superseded by revision 2 (`brand.md`, `cave-geometry.md`) wherever this page says light surface, arch or breve: all surfaces are dark, arches are cave pentagons.

Purpose: help a buyer who does not know his taste reach 3-12 relevant items in under a minute. Steps, options, order, and skip rules are configured in admin (`/admin/hediyye-tap`). Design for 2-7 steps and 2-12 options per step.

## Layout
- Dark surface, narrow container (`--mg-container-narrow` plus 24px gutters), left-aligned. Top: progress "Addım {i} / {n}" (text + 4px bar, `role="progressbar"` with values), back button (text) left.
- Question as H1 (2xl). Optional helper text (muted). Options in a `fieldset` with `legend` = the question (visually the H1; use `aria-labelledby` pattern to avoid duplication).
- Options: tiles 2 per row on mobile, 3-4 on desktop; text tile (default) or image tile (arch-free, 1:1). Single-choice steps advance on "Davam et" (not on selection, to allow change and to be keyboard friendly). Multi-select steps allow several.
- Footer actions: primary "Davam et" (disabled until a choice unless step is skippable), tertiary "Keç" when skippable.
- Last step button: "Nəticələrə bax".

## Result view (same URL, `?step=result` with answers in query)
- H1 "Sizin üçün seçdiklərimiz" ; chips of answers (each removable -> recomputes); "Cavabları dəyiş" returns to step 1 with answers prefilled.
- Results: products and gift boxes in the listing grid pattern, sorted by match then price. Max 24 then "Daha çox göstər".
- Relaxation: fewer than 3 results -> alert "Az nəticə tapıldı. “{step}” meyarını genişləndirdik." with undo link.
- Zero results: "Bu seçimlərə uyğun məhsul yoxdur." + button "Meyarları dəyiş" + link "Bütün hədiyyələr".

## States
Loading next step: instant (steps preloaded). Result loading: skeleton grid. Config error or no steps: page shows `Hədiyyə tap hazırda əlçatan deyil` with link to catalog. Browser back moves one step back, answers retained.

## A11y
Focus moves to the new step's H1 on each step change; progress announced; selection has check icon + border (not colour only); tiles are native radio/checkbox with visible labels; 44px+ targets.
