# Initial design gaps (MG-144)

Basis: read of `src/app/[locale]/page.tsx` + `page.module.css`, `src/components/layout/*`, `brand.md`, `motion.md` (Revision 4 section 0, "live today"). No browser run; items are code-and-spec findings. Order is by impact on a first impression. No new tokens, no new libraries, dark theme only.

## 1. Homepage hero has no cave window (P0) - DONE (MG-145)
- Files: `src/app/[locale]/page.tsx`, `page.module.css`, new `HeroWindow` in `src/components/home/` (client only for the one-shot opening).
- Gap: hero is text only. brand.md signature idea 2 (the cave window) and `cave-geometry.md` are absent, so the page reads as a generic dark template.
- Change: right column (>= 960px) holds the five-sided gable window with two echo outlines (`cave-600`, `cave-700`) and the `Nümunə` placeholder (void-1000 field, flat cave-900 triangle). Below 960px the window sits under the CTAs at 4:5, max 80% width, never above the H1. Text column stays first in DOM order. Window is decorative: `aria-hidden`, empty `alt`, no focus stop. Opening animation per motion.md "The cave opens"; final state at rest, no JS, reduced motion, and after any client navigation (no double entrance with the curtain).
- Acceptance: H1 is the LCP candidate and visible at t=0; no horizontal overflow at 320/375/768/1024/1440; focus order unchanged (H1 content, primary CTA, secondary CTA); no layout shift from the window (fixed aspect-ratio).

## 2. Homepage ends after the hero (P0) - DONE (MG-145)
- Files: `page.tsx`, `page.module.css`, `src/messages/az.json` + `en.json` (`home.*`).
- Gap: footer follows the hero directly. No second section, no ember panel (brand.md: one per page), so the "red is large" rule is only met by the H1.
- Change: add two bands. (a) "Kimə hədiyyə axtarırsınız?" as `h2` (3xl, ember-400) with the large-link recipient list (motion.md "Large link"). Proposed links: Ata üçün, Həyat yoldaşı üçün, İş yoldaşı üçün, Dost üçün; each goes to `/kataloq` filtered, 56px+ rows, bone text, triangle marker on hover/focus. (b) one `data-surface="ember"` panel: `h2` "Öz qutunuzu yığın" (bone-100), one sentence, ink button "Qutunu yarat" to `/oz-qutunu-yarat`. Order: hero, recipients, ember panel.
- Copy (proposal, native editor review before launch): panel text "Məhsulları özünüz seçin, biz qutuya yerləşdirək." No exclamation marks, no superlatives.
- Acceptance: exactly one `h1`, headings in order h1, h2, h2; bone-200 on ember-800 only (no stone-400); recipient rows reachable by Tab in DOM order, 44px minimum target; one primary (ember-fill) button per visible region (hero keeps it; panel uses ink).

## 3. Footer and nav links land on the 404 (P0) - DONE (MG-145)
- Files: `src/app/[locale]/[...rest]/page.tsx`, `SiteFooter.tsx`, `src/components/layout/NotFound.module.css`.
- Gap: `/catdirilma`, `/qaytarma-ve-deyisme`, `/elaqe`, `/haqqimizda`, `/mexfilik-siyaseti`, `/istifade-sertleri` have no page (motion.md section 0). A reviewer clicking the footer sees "Səhifə tapılmadı" six times.
- Change (visual-polish scope only): a shared static "content page" layout (base surface, `h1` 3xl ember-400, prose max 62ch in Source Serif 4, `h2` xl bone-100) with a short placeholder body per route and a visible `Nümunə mətn` note. Until each exists, keep the 404 but make it useful: H1 "Səhifə tapılmadı", text "Ünvanı yoxlayın və ya ana səhifəyə qayıdın.", link "Ana səhifəyə qayıt" focused-first target after route change.
- Acceptance: each footer link resolves to a page with one `h1`, `main` landmark, and focus moved to `h1` on route change (motion.md "Page transitions"); no link in the footer ends on 404 unless explicitly listed as unbuilt in HANDOFF.

## 4. Listing, product page and boxes: confirm one coherent state set (P1) - DONE (MG-147)
- Files: `src/app/[locale]/kataloq/[[...slug]]`, `mehsul/[slug]`, `src/lib/storefront/boxes-page.*` (read-only audit here; fixes go to a Frontend task).
- Gap: three screens share no verified empty, loading or error pattern. Define once and apply to all three:
  - Empty listing: centred single line, "Bu filtrlərə uyğun məhsul tapılmadı." plus tertiary link "Filtrləri sıfırla". Focus stays on the filter control that was changed; result count in a polite live region ("12 məhsul").
  - Out of stock: image at 45% opacity, text "Stokda yoxdur" (never colour alone), button disabled with the same label width (no CLS).
  - Load error: `ember-300` text with icon plus "Məhsullar yüklənmədi. Səhifəni yeniləyin." and a ghost "Yenidən yoxla" button.
  - Prices follow brand.md section 9 (`49,90 ₼`, NBSP before the symbol, `tabular-nums`).
- Acceptance: each of the three states is reachable and screenshot-verified at 375 and 1440 on listing, PDP (stock) and boxes; axe has no serious findings; no state relies on colour alone.

## 5. Header and footer polish at the seams (P1) - DONE (MG-147)
- Files: `SiteHeader.module.css`, `SiteFooter.module.css`, `StorefrontShell.module.css`.
- Gap: header has a 1px hairline but nothing marks the current page except an ember bottom border that the earth effect removes on hover; at < 72rem the header is a wrapping flex row with a full-width menu panel but no scrim or Escape-close spec in the CSS reviewed. Skip link (`.skip`) is correct; focus ring colour on the deep surface is untested.
- Change: (a) mobile menu: `Escape` closes and returns focus to the menu button; `aria-expanded` mirrors state; open panel never exceeds `100dvh - header` and scrolls inside; (b) footer: columns collapse to one column below 40rem with 44px link rows; language switcher keeps its visible-text accessible name (MG-140); (c) current-page indicator must also be exposed to forced-colors (system underline already specified).
- Acceptance: Tab order at 375px is skip link, wordmark, language/cart actions, menu button, then menu links when open; no overflow at 320px with 200% text zoom; 24x24 minimum target everywhere (WCAG 2.5.8), 44px for nav rows.

## 6. Hero typography and spacing check (P2) - DONE (MG-145)
- Files: `page.module.css`, tokens only if a value truly misses.
- Gap: `.copy h1` caps at `14ch` with `--mg-text-4xl` (48-116px). Long Azerbaijani words ("uyğun", "hədiyyə") can hard-break or leave an orphan at 320-375px; `.primary` is full-width on mobile while `.tertiary` stays left-aligned, creating an uneven edge.
- Change: add `text-wrap: balance` and `overflow-wrap: anywhere` fallback on the H1, `hyphens: manual`; on mobile make `.tertiary` full-width row with the same 48px height and left text so both CTAs align; keep `.lead` at 62ch max (currently 46ch, fine) and add `text-wrap: pretty`.
- Acceptance: no clipped or overflowing H1 at 320px and 400% zoom; both CTAs share a left edge and a 48px height on mobile; ember-400 H1 contrast on void-1000 is 5.3:1 (already in brand.md table).

## Mobile app note
This repo's mobile client is not covered by this audit; the same tokens, copy and state rules above apply when it is designed.

## MG-145 implementation notes
- Items 1, 2, 3, 6 done. Recipient rows all link to `/kataloq` (no recipient filter exists in the catalogue contract). The ember-panel button is "Qutu seç" to `/hediyye-qutulari`: `/oz-qutunu-yarat` and the hero `/hediyye-tap` have no pages yet (still 404, listed as unbuilt; the footer "Qutunu yarat" and nav links too).
- Footer help and company links (six) resolve to placeholder content pages with a `Nümunə mətn` note.

## MG-147 notes
- Item 4: listing empty/error (role alert, count live region), PDP and card out-of-stock text, and boxes empty already existed; error heading now uses the error token. Boxes has no data source before M4 (no load-error state possible); PDP load failures resolve to not-found/route error. No contract change.
- Item 5: added Escape-close with focus return, open panel max-height `100dvh - header` with inner scroll, footer link columns one column below 40rem, forced-colors underline for the current nav link. aria-expanded and 44px rows already existed.
