# MAĞARA — Visual identity

Tokens: `tokens.css` / `tokens.json`. This file explains the decisions and the rules for using them.

## 1. Identity in one paragraph

A cave in the dark with one ember burning. Coal-black frames, limestone-grey reading surfaces, and a single red used only for action and attention. Hard-edged geometry throughout, with one soft shape: the arch (a cave mouth), used as the crop for gift boxes and entry points. Type is a heavy, slightly condensed grotesque for headlines and a text serif for descriptions.

## 2. Signature ideas (spend boldness here, keep the rest quiet)

1. **The arch.** Top-rounded crop (`--mg-radius-arch`, box width <= height, typical 4:5 or 3:4). Used for: hero image, gift-box detail image, homepage category entries, 404 illustration, box-builder box silhouette. Never used for buttons, cards, avatars, or chips. Everything else is 0-4px radius.
2. **The ember breve.** In the wordmark, the breve above the Ğ is drawn as a small arch in ember red. It is the only red in the logo and is the cave mouth in miniature. The same arch glyph (without letters) is the favicon and app mark.
3. **Dark frame, daylight content.** Header, hero, footer, builder stage, and 404 use `data-surface="dark"`. Browsing grids and reading pages use the light stone surface so product photography is judged on neutral ground.
4. **Strata.** The box builder shows the box contents as horizontal layers (base, items, card) separated by hairlines of different weight (1px / 2px). It is content-driven (a box really is layered) and also the only place with a stacked-rule motif. It is not used as a generic divider.
5. **One orchestrated motion:** the hero arch opens once on first load (see `motion.md`).

Not used: gradients, glows, blobs, textures, drop-shadow cards, gold, emoji, decorative icons beside every heading, uppercase tracked labels.

## 3. Colour

### Primitives
| Token | Hex | Name / role |
|---|---|---|
| coal-950 | #121110 | Coal. Brand black, dark page background, text on light |
| coal-900 | #1c1a19 | Raised surface on dark |
| coal-800 | #2a2725 | Hairlines on dark (decorative) |
| coal-600 | #6f6b66 | Control borders on dark |
| stone-500 | #8a8680 | Control borders on light |
| stone-400 | #a7a39d | Muted text on dark |
| stone-300 | #cfcdc8 | Hairlines on light (decorative) |
| stone-200 | #ecebe8 | Limestone. Light page background, text on dark |
| stone-100 | #f6f5f3 | Raised surface on light (cards, inputs, panels) |
| slate-700 | #5a5651 | Muted text on light |
| ember-700 | #a31218 | Hover, error text on light |
| ember-600 | #c4161c | Brand red. Primary action fill, accent text on light |
| ember-400 | #ff4a3d | Red for text and hover on dark |
| green-700 / 400 | #1f6b45 / #4fbf84 | Success (light / dark) |
| amber-700 / 400 | #8a5a00 / #e3a53a | Warning (light / dark) |

### Contrast (WCAG 2.2 AA) — every pair allowed in UI
Ratios computed from the sRGB relative-luminance formula; hand-derived, accurate to about ±0.05. QA must re-verify with an automated checker on the built UI.

| Foreground on background | Ratio | Use | Requirement met |
|---|---|---|---|
| coal-950 on stone-200 | 15.8:1 | body text, light surface | AA, AAA |
| coal-950 on stone-100 | 17.3:1 | text on cards | AA, AAA |
| slate-700 on stone-200 | 6.1:1 | muted text | AA |
| slate-700 on stone-100 | 6.7:1 | muted text on cards | AA |
| ember-600 on stone-200 | 5.1:1 | accent text, links in prose | AA |
| ember-600 on stone-100 | 5.5:1 | accent text on cards | AA |
| ember-700 on stone-200 | 6.6:1 | error text, hover link | AA |
| stone-200 on ember-600 | 5.1:1 | primary button label | AA |
| stone-200 on coal-950 | 15.8:1 | text on dark | AA, AAA |
| stone-200 on coal-900 | 14.5:1 | text on raised dark | AA, AAA |
| stone-400 on coal-950 | 7.5:1 | muted text on dark | AA |
| stone-400 on coal-900 | 6.9:1 | muted text on raised dark | AA |
| ember-400 on coal-950 | 5.7:1 | accent/error text on dark | AA |
| ember-400 on coal-900 | 5.2:1 | accent/error text on raised dark | AA |
| coal-950 on ember-400 | 5.7:1 | primary button hover label on dark | AA |
| green-700 on stone-200 / stone-100 | 5.4 / 5.9:1 | success text | AA |
| amber-700 on stone-200 / stone-100 | 5.0 / 5.4:1 | warning text | AA |
| green-400 on coal-950 / coal-900 | 8.2 / 7.5:1 | success text on dark | AA |
| amber-400 on coal-950 | 8.7:1 | warning text on dark | AA |
| stone-500 vs stone-100 / stone-200 | 3.3 / 3.0:1 | input and checkbox borders (non-text 3:1) | AA 1.4.11 |
| coal-600 vs coal-950 / coal-900 | 3.6 / 3.3:1 | input borders on dark | AA 1.4.11 |
| ember-600 vs coal-950 | 3.1:1 | red button boundary on dark (non-text) | AA 1.4.11 |
| coal-950 focus ring vs stone-200/100 | 15.8 / 17.3:1 | focus on light | AA 2.4.7, 1.4.11 |
| stone-200 focus ring vs coal-950/900 | 15.8 / 14.5:1 | focus on dark | AA |

Forbidden pairs: ember-600 text on coal (3.1:1, fails for text); ember-400 on light (fails); stone-300 or stone-400 as text on light; stone-500 as text anywhere; red text smaller than 16px on dark without ember-400. Disabled controls are exempt from contrast but must not be the only carrier of information.

Rules of use:
- Primary action (ember fill) appears at most once per visible region. Secondary = ink (coal fill on light, stone fill on dark). Tertiary = underlined text link.
- Red text for sale or price change must be paired with a word ("Endirim") or the struck-through old price, never colour alone.
- Errors use red plus an icon plus text. Status chips use text labels; colour is a reinforcement.

## 4. Typography

| Role | Family | Licence | Package (self-host, no CDN) |
|---|---|---|---|
| Display and UI | Archivo (variable: wght 100-900, wdth 62-125) | SIL OFL 1.1 | npm `@fontsource-variable/archivo` (import the `wdth` variant) |
| Long text (product descriptions, legal, editorial) | Source Serif 4 (variable: wght, opsz) | SIL OFL 1.1 | npm `@fontsource-variable/source-serif-4` |

Why: Archivo at width 75-80 and weight 800 gives the compact, heavy, industrial headline voice that suits a masculine brand without costume. Source Serif 4 gives a warm, premium reading texture for descriptions and keeps long Azerbaijani text comfortable.

Frontend must verify before bundling: both fonts render U+0259 ə, U+018F Ə, U+011F ğ, U+011E Ğ, U+0131 ı, U+0130 İ, ö ş ç ü and their capitals, and U+20BC ₼. Include the `latin` and `latin-ext` subsets (ə lives in latin-ext). If ₼ is missing, render prices as `49,90 AZN` or use an inline SVG glyph; do not fall back silently to a different font for one character. If Archivo lacks ə, fall back to IBM Plex Sans (OFL, `@fontsource/ibm-plex-sans`) and report back. Preload only the two woff2 files used above the fold; `font-display: swap`; size-adjusted fallback metrics to limit CLS.

### Scale (fluid; tokens `--mg-text-*`)
| Token | Size | Line height | Family / weight | Use |
|---|---|---|---|---|
| 4xl | 48-96px | 0.98 | Display 800, wdth 78, tracking -0.02em | Homepage hero headline only |
| 3xl | 38-64px | 0.98 | Display 800 | Page hero, 404 |
| 2xl | 30-44px | 1.15 | Display 700, wdth 80 | H1 on listing/detail, section titles |
| xl | 24-30px | 1.15 | Display 700 | H2 |
| lg | 20-22px | 1.3 | UI 600 | H3, card titles, prices on detail |
| md | 18px | 1.65 | Text (serif) 400 | Long descriptions |
| base | 16px | 1.4-1.5 | UI 400/500 | Default UI text, inputs (never below 16px: prevents iOS zoom) |
| sm | 14px | 1.4 | UI 400/500 | Meta, captions, table cells |
| xs | 13px | 1.4 | UI 500 | Legal fine print, badges (minimum size) |

Rules: sentence case everywhere (Azerbaijani capitalisation rules, no Title Case). Left-aligned; centre only for single-line empty states and the 404. Prose measure max 62ch. No uppercase transforms. Numerals in prices and tables use `font-variant-numeric: tabular-nums`. Headings use `text-wrap: balance`; paragraphs `text-wrap: pretty`. Set `lang="az"` on `<html>`.

## 5. Logotype

- Wordmark text: MAĞARA, uppercase, Archivo wght 800, wdth 112, tracking +0.04em. Delivered as an outlined SVG (convert text to paths so it never depends on font loading). The Ğ is built from a normal G plus a custom breve.
- The breve is a semicircular arch (width = 0.6 of the G cap width, stroke weight equal to the letter stem), filled ember-600 on light and ember-400 on dark. All other letters: coal-950 on light, stone-200 on dark.
- Mark only (favicon, app icon, avatar): the arch alone, a solid ember-600 arch shape on coal-950 square. Path (24x24 viewBox): `M5 21V12a7 7 0 0 1 14 0v9z`.
- Clear space: the height of the letter A on all sides. Minimum wordmark width 96px; below that use the mark only.
- Misuse: no outline, shadow, gradient, rotation, stretched proportions, red letters other than the breve.
- Until the designer delivers the outlined SVG, the frontend may implement an interim text wordmark in Archivo with an absolutely positioned SVG arch over the Ğ; mark it `TODO(brand)`.

## 6. Iconography

- Style: 24px grid, 1.5px stroke, square caps and miter joins (hard-edged, matches the type), no fills except the mark. Colour inherits `currentColor`.
- Source: use one open-licence set (recommend Lucide, ISC licence, npm `lucide`, tree-shaken individual SVGs) so Frontend does not hand-draw icons. Required set: search, cart (bag), user, heart (wishlist, only if the wishlist is built), menu, close, chevron-down/right/left, plus, minus, filter, sliders, truck, gift, package, tag, check, alert, info, lock, edit, trash, eye, calendar, map-pin, phone, mail, upload, grip-vertical, arrow-up/down, external-link. Icons are `aria-hidden` when paired with text; icon-only buttons need an accessible name.
- No emoji anywhere in UI or copy.

## 7. Imagery and photography direction

- Product shots: single object or composed box on neutral stone-200/coal backgrounds, hard side light, visible material texture (leather, wood, metal, paper). Consistent 4:5 portrait frame, product occupying 70-80%.
- Gift boxes: always shown closed (hero, arched crop) and open (contents laid flat, top-down, labelled items); the open view is what reduces buyer anxiety.
- Lifestyle: hands, desks, workshop surfaces, coffee, travel; faces optional and never stock-smiling. No beards-and-axes cliché.
- Colour grade: slightly desaturated, warm shadows, red used only if the product is red. No filters.
- Sizes: serve responsive AVIF/WebP with `srcset`; ratios 4:5 (cards), 1:1 (detail gallery thumbs), 3:4 arch, 16:9 editorial banners. Always `width`/`height` attributes to prevent CLS; alt text describes the product (admin field, required).
- Placeholder (until real photography): flat stone-300 field with a centred arch outline in stone-500 at 1.5px; no stock images or generated imagery.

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
- Numbers: `49,90 ₼`; dates `12 dekabr 2026`; times 24h `14:30`.
- Copy in specs is a proposal; a native Azerbaijani editor must review before launch (record in backlog). Strings go into i18n resource files, never hard-coded.
- Terms: product = "məhsul", gift box = "hədiyyə qutusu", cart = "səbət", order = "sifariş", delivery = "çatdırılma", discount = "endirim", promo code = "promo kod".
