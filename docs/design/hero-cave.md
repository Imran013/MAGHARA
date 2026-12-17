# Home hero: headline, living cave, stone-tool cursor (MG-224)

Spec only. Builds on `motion.md` Revision 4 and `cave-geometry.md`. The first implementation (commits 8546cd1, 6236406) was reverted; do not reuse it.

## 1. Headline (`home.title`)
| Locale | Copy |
|---|---|
| az | `Mağaradan çıxartma, mağarasın gözəlləşdir.` (exact, keep the comma and final period) |
| en | `Don't leave the cave. Make it beautiful.` (proposed, owner to confirm) |

- Same `h1` rule as now: `--mg-text-4xl`, `max-width: 14ch`, `text-wrap: balance`, `overflow-wrap: anywhere`, `hyphens: manual`. Expected az breaks: `Mağaradan / çıxartma, / mağarasın / gözəlləşdir.` (longest word 12 characters, fits 14ch).
- Fit check: no horizontal scroll at 320px and at 400% zoom, four lines max at 320px, no clipped descenders (ə, ş, ğ, ç, ı keep line-height `--mg-leading-display`). The `overflow-wrap: anywhere` is only a safety net; a mid-word break at 320px is a defect, so lower the clamp for that width rather than accept it.
- Colour: the existing red heading token, unchanged; contrast already passes on the void background (re-check only if the token changes).
- Edit only the two message values; the key name stays.

## 2. Cursor: reuse, do not invent
- Asset: the existing `src/app/[locale]/stone-tool.svg`, 32 x 32, hotspot `2 2`, same media guard as motion.md Rev. 4 section 3: `@media (hover: hover) and (pointer: fine) and (forced-colors: none) { cursor: url('./stone-tool.svg') 2 2, pointer; }`. Each CSS module that needs it references the asset by a relative URL (as the header and footer already do); no new file, no JS, no overlay, no following element.
- Applies to exactly two targets: (a) the hero cave stage (`.stage` in `HeroWindow.module.css`), and (b) the wordmark link (`Wordmark.module.css` `.wm`, or the anchor that wraps it; the rule must sit on the link itself because a link's own cursor overrides an inherited one). Fallback keyword is `pointer` on the wordmark (it is a link) and `default` on the cave (it is decorative, not interactive).
- The cave stays `aria-hidden` and non-focusable. The cursor is decoration only: nothing depends on it, keyboard and touch are unchanged, reduced motion keeps it (it does not move).
- Wordmark rule applies in every place the wordmark renders (header, footer, hero `xl` variant if it is a link). Mobile menu stays system cursor (no fine pointer there anyway).

## 3. Cave motion (pointer-follow)
- Scope: fine pointers only (`hover: hover` and `pointer: fine`) and `prefers-reduced-motion: no-preference`. Otherwise the cave is the static final state from `cave-geometry.md`.
- Effect: depth parallax, no tilt of the whole stage. Pointer position inside the stage maps to two CSS custom properties `--px`, `--py` in the range -1 to 1, set by one throttled `pointermove` handler on the stage (write at most once per animation frame using a single pending flag, no continuous rAF loop). `pointerleave` resets both to 0.
- Layers (all `transform`/`translate` only, no layout properties): outer echo ring moves up to 6px opposite the pointer, inner echo ring 4px opposite, the `.window` stays fixed, the light `.cone` moves up to 10px toward the pointer and its apex shifts, giving the sense of a torch swinging. Sample text never moves.
- Easing: `transition: translate var(--mg-duration-base) var(--mg-ease-stone)` so motion lags like heavy stone; no spring, no bounce.
- Idle (no pointer, or after leave): the cone returns to rest in the same transition. An optional slow idle breathing of the cone (scale 1 to 1.02, 6s) is NOT included; add only if the owner asks, and never under reduced motion.
- Reduced motion: no handler attached, no transitions, static cave (the first-load opening animation already collapses; keep that).
- Touch: no parallax, no pointer handler (cannot hover). Do not map device tilt.
- Colours: only brand tokens already used (`--mg-void-1000`, `--mg-cave-600/700/900`); no new glow, gradient or blur. Performance: `will-change` only on the cone and rings while pointer is inside; no filters; handler is passive; Lighthouse/INP unaffected (check with the performance skill if doubted).

## 4. Conflicts with motion.md (owner decisions)
1. Rev. 4 section 3 says "Never on the whole hero" and lists the CTA, header tabs and footer columns as the only targets. Putting the tool cursor on the cave stage and wordmark needs an owner-approved amendment: the cursor is allowed on the cave stage (not on the text column or CTAs' surroundings) and on the wordmark. If the owner does not amend, drop section 2 targets (a) and (b).
2. Rev. 4 section 3 calls the cursor TEMPORARY until a gift-box promo surface exists. State whether the cave now becomes a permanent target.
3. The wordmark in the header already sits beside tabs that use the cursor; the wordmark is a home link, so confirm it should show the tool and not the pointer.
4. motion.md line 109 forbids card lift and reveals outside the allowed list; the parallax is a new pointer-driven effect and should be added to the Revision 4 list.
5. English headline copy is a proposal; the owner confirms or supplies it.
6. The accepted trade-off (the cursor replaces a user's enlarged system pointer) now covers a large cave area, not only a small CTA; confirm acceptable. A smaller alternative: apply it to the cone only.

## 5. Checks
Keyboard: tab order and focus rings unchanged (the cave is not focusable). Screen reader: the h1 reads the full sentence once. 320, 375, 768, 1024, 1440px: no overflow or layout shift. Forced colors: system cursor. Touch device and reduced motion: static cave.
