# MAĞARA — Visual identity (revision 2, MG-023)

Tokens: `tokens.css` / `tokens.json`. Geometry: `cave-geometry.md`. Motion: `motion.md`. Hover research: `interaction-research.md`. This file explains the decisions and the rules for using them.

Revision 2 replaces the light-heavy direction the owner rejected. What changed: the product is one dark theme (no light surfaces at all), red is large and present, the soft red is warmer and less saturated, the cave is a triangle (five-sided where images sit) instead of a semicircle, the letter A of the wordmark is the cave, and windows and product cards move.

## 1. Identity in one paragraph

You are standing inside a cave looking at the mouth. Everything around you is near-black with a warm brown cast, bone-coloured text is the only light, and red is the fire: big red headlines, one deep-red panel, the primary button. The recurring shape is the triangle: the cave mouth, the pentagon image windows cut from it, the markers, the letter A. Type is a heavy, slightly condensed grotesque for headlines and a text serif for descriptions.

## 2. Signature ideas (spend boldness here, keep the rest quiet)

1. **Big red display type.** H1 and H2 are set in soft red (`ember-400`) at large sizes (homepage H1 up to 116px, section titles 36-60px). This is the loudest element on every page. Body, card titles and prices stay bone.
2. **The cave window.** Every image that matters is a five-sided gable (triangular roof on a rectangular wall), with echo outlines behind it. It opens on load and reacts to the pointer. See `cave-geometry.md`.
3. **The cave-A.** The last A of MAĞARA is drawn as a triangular cave mouth with an ember burning inside (section 5).
4. **Reveals on products.** Cards do something when you reach them: a wallet opens, a gift box lifts its lid, a watch and belt scrub through images. See `interaction-research.md`.
5. **Strata.** The box builder shows the box contents as horizontal layers separated by hairlines (1px / 2px), inside the pentagon. It is content-driven (a box is layered).

Not used: light backgrounds, light cards, semicircles, arches, glows, blurred blobs, drop-shadow cards, gold, emoji, decorative icons beside every heading, uppercase tracked labels, gradient washes. The only translucent overlay shapes are the flat, hard-edged light shafts inside windows.

## 3. Colour

### Surfaces (three scopes, one theme)
| Scope | Attribute | Background | Used for |
|---|---|---|---|
| Base | none (default) | `cave-950` #100e0d | page body, reading areas, forms, lists, admin |
| Deep | `data-surface="deep"` | `void-1000` #0a0908 | header, hero, footer, box-builder stage, 404, auth panel |
| Raised | `--mg-bg-raised` | `cave-900` #1a1715 | inputs, cards, sheets, dialogs, panels |
| High | `--mg-bg-high` | `cave-800` #25211e | hover rows, chips, echo layers, image placeholder light cone |
| Ember | `data-surface="ember"` | `ember-800` #7a2219 | the single deep-red panel per page (homepage custom-box band, listing editorial tile, one promotional block) |

No surface is light. There is no `light` theme and no `prefers-color-scheme: light` branch. Light neutrals exist only as text, lines and the ink-button fill.

### Primitives
| Token | Hex | Role |
|---|---|---|
| void-1000 | #0a0908 | Deepest surface; image placeholder ground |
| cave-950 | #100e0d | Page background |
| cave-900 | #1a1715 | Raised surface |
| cave-800 | #25211e | High surface, hover |
| cave-700 | #2e2926 | Decorative hairlines |
| cave-600 | #4a433d | Strong decorative lines, ring outlines |
| stone-500 | #7b7268 | Control borders (non-text 3:1) |
| stone-400 | #aca59b | Muted text |
| bone-200 | #ece7e0 | Body text, focus ring, ink-button fill |
| bone-100 | #f6f1ea | Strongest text, label on red fill |
| ember-800 | #7a2219 | Deep red panel |
| ember-600 | #b9382a | Primary action fill |
| ember-400 | #e5523f | Red display type, accents, button hover fill |
| ember-300 | #f0705f | Small red text (errors) |
| green-400 / amber-400 | #4fbf84 / #e3a53a | Success / warning |

Softened red, before and after: old brand red `#c4161c` (hue 358, fully saturated) and old on-dark red `#ff4a3d` are replaced by a warmer, less saturated family: `#e5523f` (hue 7, saturation 77%) for display, `#b9382a` for fills, `#f0705f` for small text, `#7a2219` for the panel.

### Red display text versus red action (they must never be confused)
| | Red display text | Red action |
|---|---|---|
| Colour | `ember-400` on the text itself | `ember-600` fill with `bone-100` label |
| Form | Large type, no box, no underline | Rectangle with a 48px height, 2px radius, 24px side padding |
| Where | H1, H2, key numerals (prices on detail pages, capacity meter, totals) | "Hədiyyə tap", "Səbətə at", "Qutunu yarat" |
| Interactive? | Never (except heading-sized links that also have a hover arrow marker and an underline on focus) | Always |
| Count | Many per page | One primary action per visible region |
Rule: if it is red and can be pressed, it is a filled rectangle. If it is red and is not a filled rectangle, it cannot be pressed. Red text links are not allowed; links in prose are bone with an underline.
On the ember panel red display text would vanish, so headings turn `bone-100` and the primary action inverts to a bone fill with a `cave-950` label (the tokens remap automatically under `data-surface="ember"`).

### Contrast (WCAG 2.2 AA) — every pair allowed in UI
Ratios computed from the sRGB relative-luminance formula by hand, accurate to about ±0.05. QA must re-verify with an automated checker on the built UI.

| Foreground on background | Ratio | Use | Requirement met |
|---|---|---|---|
| bone-200 on void-1000 | 16.2:1 | text on deep surface | AA, AAA |
| bone-200 on cave-950 | 15.7:1 | body text | AA, AAA |
| bone-200 on cave-900 | 14.5:1 | text on raised | AA, AAA |
| bone-200 on cave-800 | 13.0:1 | text on hover/high | AA, AAA |
| bone-100 on cave-950 | 17.1:1 | strongest text | AA, AAA |
| stone-400 on void-1000 / cave-950 | 8.2 / 7.9:1 | muted text | AA, AAA |
| stone-400 on cave-900 / cave-800 | 7.3 / 6.6:1 | muted text on raised/high | AA |
| ember-400 on void-1000 | 5.3:1 | red display text, any size | AA |
| ember-400 on cave-950 | 5.1:1 | red display text, any size | AA |
| ember-400 on cave-900 | 4.8:1 | red display text on raised | AA |
| ember-400 on cave-800 | 4.3:1 | red display text on hover/high, large text only (>= 24px, or >= 18.66px bold) | AA large |
| ember-300 on cave-950 / cave-900 / cave-800 | 6.6 / 6.1 / 5.5:1 | small red text: errors, validation | AA |
| bone-100 on ember-600 | 5.1:1 | primary button label | AA |
| bone-200 on ember-600 | 4.7:1 | tag and count-badge text | AA |
| cave-950 on ember-400 | 5.1:1 | primary button hover label | AA |
| cave-950 on bone-200 | 15.7:1 | ink button label | AA, AAA |
| bone-200 on ember-800 | 8.3:1 | text on the red panel | AA, AAA |
| bone-100 on ember-800 | 9.0:1 | headings on the red panel | AA, AAA |
| green-400 on cave-950 / cave-900 | 8.4 / 7.8:1 | success text | AA |
| amber-400 on cave-950 / cave-900 | 8.9 / 8.3:1 | warning text | AA |
| stone-500 vs cave-950 / cave-900 / cave-800 | 4.1 / 3.8 / 3.4:1 | input and checkbox borders (non-text 3:1) | AA 1.4.11 |
| ember-600 vs cave-950 / void-1000 | 3.4 / 3.5:1 | red button boundary against the page (non-text) | AA 1.4.11 |
| bone-200 focus ring vs cave-950 / ember-800 | 15.7 / 8.3:1 | focus on page / red panel | AA 2.4.7, 1.4.11 |

Forbidden pairs (all fail for text): stone-400 on ember-800 (4.2:1; use bone-200 there); ember-400 or ember-600 on ember-800; ember-600 as text on any dark surface (3.4:1); ember-400 below 24px on cave-800; stone-500 as text (4.1:1); cave-600 or cave-700 as text. Disabled controls are exempt from contrast but must not be the only carrier of information.

Rules of use:
- Red display text: H1, H2, large numerals. Not for body copy, not for labels, not for links, not below 24px unless bold >= 18.66px and on cave-950/void-1000/cave-900. The word "Endirim" tag is a filled red tag with bone text, not red text.
- Primary action (ember fill) appears at most once per visible region. Secondary = ink (bone fill, dark label). Tertiary = underlined bone text link.
- Red for sale or price change is paired with a word ("Endirim") or the struck-through old price, never colour alone.
- Errors use `ember-300` text plus an icon plus text. Status chips use text labels; colour is a reinforcement.
- The ember panel appears once per page. It is the loudest block after the hero; do not stack two.

## 4. Typography

| Role | Family | Licence | Package (self-host, no CDN) |
|---|---|---|---|
| Display and UI | Archivo (variable: wght 100-900, wdth 62-125) | SIL OFL 1.1 | npm `@fontsource-variable/archivo` (import the `wdth` variant) |
| Long text (product descriptions, legal, editorial) | Source Serif 4 (variable: wght, opsz) | SIL OFL 1.1 | npm `@fontsource-variable/source-serif-4` |

Why: Archivo at width 78 and weight 800 gives the compact, heavy, industrial headline voice that suits a masculine brand without costume, and it holds up as very large red type. Source Serif 4 gives a warm reading texture for descriptions and keeps long Azerbaijani text comfortable on dark (use weight 400, not 300, on dark).

Frontend must verify before bundling: both fonts render U+0259 ə, U+018F Ə, U+011F ğ, U+011E Ğ, U+0131 ı, U+0130 İ, ö ş ç ü and their capitals, and U+20BC ₼. Include the `latin` and `latin-ext` subsets (ə lives in latin-ext). If ₼ is missing, render prices as `49,90 AZN` or use an inline SVG glyph. If Archivo lacks ə, fall back to IBM Plex Sans and report back. Preload only the two woff2 files used above the fold; `font-display: swap`; size-adjusted fallback metrics to limit CLS.

### Scale (fluid; tokens `--mg-text-*`)
| Token | Size | Line height | Family / weight | Colour | Use |
|---|---|---|---|---|---|
| 4xl | 48-116px | 0.94-0.96 | Display 800, wdth 78, tracking -0.02em | ember-400 | Homepage hero headline only |
| 3xl | 44-88px | 0.95 | Display 800, wdth 78 | ember-400 | Page H1 (listing, gift box), big statements ("Kimə hədiyyə axtarırsınız?") |
| 2xl | 36-60px | 0.98-1.0 | Display 800, wdth 78 | ember-400 | Section H2, large numerals (steps, prices on detail) |
| xl | 24-30px | 1.1 | Display 700-800, wdth 80 | bone-100 | Sheet/dialog titles, box card names, nav drawer links |
| lg | 20-22px | 1.25 | UI 600 | bone-200 | H3, card titles |
| md | 18px | 1.55-1.65 | UI or text serif 400 | bone-200 | Lead text, long descriptions |
| base | 16px | 1.4-1.5 | UI 400/500 | bone-200 | Default UI text, inputs (never below 16px) |
| sm | 14px | 1.4 | UI 400/500 | stone-400 or bone-200 | Meta, captions, table cells |
| xs | 13px | 1.4 | UI 500 | stone-400 | Legal fine print, badges (minimum size) |

Rules: sentence case everywhere (Azerbaijani capitalisation rules, no Title Case). Left-aligned; centre only for single-line empty states and the 404. Prose measure max 62ch. No uppercase transforms. Numerals in prices and tables use `font-variant-numeric: tabular-nums`. Headings use `text-wrap: balance`; paragraphs `text-wrap: pretty`. Set `lang="az"` on `<html>`. Whole headings are red; do not accent one word of a headline in a different colour. Admin screens use the same red H1 at `2xl` (not `3xl`) to keep tools calm.

## 5. Logotype

### The cave-A
- Wordmark: MAĞARA, uppercase, Archivo wght 800, wdth 112, tracking +0.04em, colour `bone-100`. The **last A** (the sixth letter) is replaced by the cave-A glyph. The **Ğ keeps its normal breve** from the font. No ember breve anywhere.
- Why the last A: (1) the word then ends on the opening, like walking out of a cave into light, and the rhythm M-A-Ğ-A-R-[cave] makes the glyph read as a deliberate full stop rather than a typo; (2) it is as far as possible from the Ğ, so two special marks never compete; (3) the first A sits directly under the M's peaks and a cave shape there reads as part of the M; (4) in the cropped mark and footer wordmark the last letter is the natural place for an end-cap.
- Geometry (viewBox 104 x 100, cap-height square, baseline at y=100): body = trapezoid `M0 100 L36 0 H68 L104 100 Z` (flat apex 32 wide, like Archivo's A); mouth = triangle cut out with even-odd fill `M30 100 L52 30 L74 100 Z` (apex at 30% of the height, legs 30 wide at the base, opening 44 wide); ember = small triangle sitting on the baseline inside the mouth `M40 100 L52 62 L64 100 Z`. Body is `currentColor` (bone-100), ember is `ember-400`.
- Inline SVG (this is what the mockups use; symbol id `wm-a`):
```
<svg class="wm-a" viewBox="0 0 104 100" aria-hidden="true">
  <path fill="currentColor" fill-rule="evenodd" d="M0 100L30 0H74L104 100ZM26 100L52 28L78 100Z"/>
  <path fill="#e5523f" d="M35 100L52 50L69 100Z"/>
</svg>
```
- Sizing in running text: `height: 0.7em; width: 0.728em; vertical-align: baseline; margin-left: 0.03em`. 0.7em approximates Archivo's cap height; Frontend must measure the real cap height and adjust the em factor so the glyph top aligns with the M.
- The rest of the letters stay live text in the interim. Final deliverable (needs font tooling the designer does not have): outline M, Ğ, A, R, A as paths and compose with the cave-A in one SVG so the wordmark never depends on font loading. Mark this `TODO(brand)` in code until then.
- Clear space: the height of the cave-A on all sides. Minimum wordmark width 96px; below that use the mark only.
- Misuse: no outline, shadow, gradient, rotation, stretched proportions; no red letters other than the ember inside the A; no cave-A on a light background (the product has none, and the ember would lose contrast); do not replace other As.

### Mark (favicon, app icon, avatar)
The cave-A alone on a `cave-950` square: bone body, ember inside. 32 x 32:
```
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" fill="#100e0d"/>
  <path fill="#ece7e0" fill-rule="evenodd" d="M4 27.1L12.3 4H19.7L28 27.1ZM10.9 27.1L16 10.9L21.1 27.1Z"/>
  <path fill="#e5523f" d="M13.2 27.1L16 18.3L18.8 27.1Z"/>
</svg>
```
Used inline as the `<link rel="icon">` data URI in the mockups. Export 180 and 512 PNGs from the same SVG for Apple touch and manifest icons. The old arch mark is retired.

## 6. Iconography

- Style: 24px grid, 1.5px stroke, square caps and miter joins (hard-edged, matches the type), no fills except the mark. Colour inherits `currentColor`.
- Source: use one open-licence set (recommend Lucide, ISC licence, npm `lucide`, tree-shaken individual SVGs). Required set: search, cart (bag), user, heart (only if the wishlist is built), menu, close, chevron-down/right/left, plus, minus, filter, sliders, truck, gift, package, tag, check, alert, info, lock, edit, trash, eye, calendar, map-pin, phone, mail, upload, grip-vertical, arrow-up/down, external-link. Icons are `aria-hidden` when paired with text; icon-only buttons need an accessible name.
- Triangle glyphs (list markers, success marker, image-frame ticks, large-link hover marker) are CSS `clip-path` triangles, 10-11px, not icons.
- No emoji anywhere in UI or copy.

## 7. Imagery and photography direction

- Product shots: single object or composed box on a dark ground (cave-900 to void-1000), hard side light, visible material texture (leather, wood, metal, paper); a lit area behind the object is welcome. Consistent 4:5 portrait frame, product occupying 60-75% (the pentagon crop trims the upper corners, so keep the object centred and below the roof line). The photo is delivered as a plain rectangle; the pentagon is applied by CSS clip-path.
- Gift boxes: always shown closed (hero window) and open (contents laid flat, top-down, labelled items); the open view is what reduces buyer anxiety. A red ribbon or band on a box is on-brand; it is the product's colour.
- Lifestyle: hands, desks, workshop surfaces, coffee, travel; faces optional and never stock-smiling. No beards-and-axes cliché. Low-key lighting; avoid white seamless backgrounds (they punch a hole in the dark page).
- Colour grade: warm shadows, slightly lifted blacks so the photo does not merge with `void-1000`. Red only if the product is red. No filters.
- Sizes: serve responsive AVIF/WebP with `srcset`; ratios 4:5 (cards, windows), 1:1 (detail gallery thumbs), 16:9 editorial banners (rectangular; the cave appears there only as an overlay triangle). Always `width`/`height` attributes to prevent CLS; alt text describes the product (admin field, required).
- Placeholder (until real photography): `void-1000` field with a flat `cave-900` triangle (the light cone) and the product silhouette; label "Nümunə". No stock or generated imagery.

## 8. Tone of voice (Azerbaijani UX copy)

Principles: second person formal-polite "siz" (Siz, Sizin); active verbs; short; no exclamation marks except real confirmation; no superlatives or unverifiable claims; no marketing filler.

| Do | Don't |
|---|---|
| "Səbətə at" (button names what happens) | "Göndər", "OK" |
| "Sifarişiniz qəbul edildi." | "Təbriklər!!! Sifarişiniz uğurla göndərildi!" |
| "E-poçt ünvanı düzgün formatda deyil." | "Xəta baş verdi." |
| "Bu qutuda 4 məhsul var: …" | "Möhtəşəm qutu!" |

- One action keeps one name through the flow: "Səbətə at" button -> "Səbətə əlavə olundu" toast.
- Errors state what happened and how to fix it; no apology, no blame.
- Empty states suggest the next step.
- Numbers, money, dates: see "9. Number, money and date formats".
- Copy in specs is a proposal; a native Azerbaijani editor must review before launch (record in backlog). Strings go into i18n resource files, never hard-coded.
- Terms: product = "məhsul", gift box = "hədiyyə qutusu", cart = "səbət", order = "sifariş", delivery = "çatdırılma", discount = "endirim", promo code = "promo kod".

## 9. Number, money and date formats

Decided in MG-044. Verified against `src/server/shared/money.ts`, `time.ts` and their tests. All times are Asia/Baku, 24h. In az, the space before `₼` is a no-break space (U+00A0), so the symbol never wraps onto its own line.

| Item | az (default) | en (`/en`) | Rule |
|---|---|---|---|
| Price, fractional | `49,90 ₼` | `₼49.90` | Decimal `,` in az, `.` in en; symbol after (az), before (en). |
| Price, whole manat | `129,00 ₼` | `₼129.00` | Always show two decimals. Keeps columns, totals and the mockups consistent; never `129 ₼` in a price. |
| Price, thousands | `1.234,50 ₼` | `₼1,234.50` | az groups with `.`, en with `,`. 4-digit amounts are grouped too. |
| Negative | `-2,50 ₼` | `-₼2.50` | Hyphen-minus, no parentheses. |
| Free | `Pulsuz` | `Free` | Copy, not `0,00 ₼`. |
| Price range | `49,90 – 89,90 ₼` | `₼49.90 – ₼89.90` | Spaced en dash. |
| Filter chips and inputs | `20 – 60 ₼`, `20 ₼-dək` | same digits, `₼20 – ₼60` | Whole manat, no decimals, only for filter bounds (not prices). |
| Long date (default) | `12 dekabr 2026` | `12 December 2026` | Used everywhere customer-facing. Month names lower-case in az, capitalised in en. |
| Short date | `12.12.2026` | not used (use long date) | `dd.MM.yyyy`, admin tables and dense lists only. |
| Time | `14:30` | `14:30` | 24h, same in both locales. |
| Date and time | `12 dekabr 2026, 14:30` | `12 December 2026, 14:30` | Comma, then time. Dense admin form: `12.12.2026 14:30`. |

Rationale: az-AZ (CLDR) uses `.` for grouping, `,` for decimals and a trailing spaced `₼`, so the formatter output is the standard and the mockups already match it. The earlier NFR-09 sample `1 234,50 ₼` (space grouping) is not az-AZ. Long dates read without ambiguity and match the warm editorial tone (section 8); `dd.MM.yyyy` is kept only where width matters.

Required follow-ups:
1. `docs/product/requirements.md` NFR-09 (owner: product-analyst or Team Lead): replace `dates dd.MM.yyyy` and `currency format 1 234,50 ₼ via Intl az-AZ` with "az money `1.234,50 ₼` (dot grouping, comma decimals, NBSP before ₼, always two decimals); az dates `12 dekabr 2026` (short `dd.MM.yyyy` in admin tables only), time `14:30`; formats come from the shared formatters, not `Intl`". Keep the en sample.
2. `src/server/shared`: no change to `formatMoney` or `formatDate`. Add (backend-engineer) `formatDateShort(date)` returning `dd.MM.yyyy` and `formatDateTime(date, locale)` returning `<long date>, HH:mm`, plus an admin short form `dd.MM.yyyy HH:mm`, each with tests. Until then, no screen may build these strings by hand.
3. Frontend: client components must not re-implement formatting; pass pre-formatted strings or use a client-safe copy generated from the same rules.
