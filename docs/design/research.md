# MAĞARA — Design research (MG-013)

> Principles 3 and 5 (arch, light content) are superseded by revision 2: see `brand.md` and `cave-geometry.md`.

Status: Phase 3 deliverable. Desk research and reasoning from the owner brief; no primary user research exists yet. Items marked ASSUMPTION need owner or analytics validation after launch.

## 1. Subject and positioning

- Business: online store for gifts and ready-made or custom gift boxes for men. Currency AZN, initial language Azerbaijani.
- Name: "mağara" means cave. A cave is a private, enclosed place you go into to find something valuable. That is the identity thread: dark enclosure, a single warm point of red (an ember), an opening you step through (the arch).
- Positioning: the confident, no-nonsense gift shop that removes the guesswork from buying for a man. Premium without ceremony; masculine without caricature (no beards-and-axes clichés, no gold, no faux-leather textures).
- Tone: calm, direct, knowledgeable. Short sentences. It advises ("Bu qutu qəhvə sevənlər üçündür") rather than sells ("Ən yaxşı qiymətlər!").

## 2. Audience

The recipient is a man. The buyer is usually someone else. Design for the buyer.

| Segment | Who | Needs | Design response |
|---|---|---|---|
| Partner buyer (ASSUMPTION: largest) | Wife, girlfriend, fiancée | Does not know what he would like; fears a wrong or cheap-looking gift; wants it to look considered | Guided gift discovery; "who is it for / occasion / budget" steps; gift boxes shown as finished, ready-to-give objects; card message and wrapping options in checkout |
| Family buyer | Mother, sister, adult child | Age-appropriate suggestions, reassurance on quality and delivery date | Filters by recipient relationship and budget; clear delivery estimate on product page |
| Colleague / corporate buyer (ASSUMPTION) | Office organiser, manager | Several identical boxes, invoice, date certainty | Quantity-friendly cart; invoice fields at checkout (placeholder, depends on business decision) |
| Self-purchaser | Man buying for himself | Fast, no fuss, honest specs | Fast listing, search, clear product detail |

Context of use (ASSUMPTION, validate with analytics): mostly mobile, often in short sessions, frequently deadline-driven (an occasion in days). Therefore: the delivery date and stock status must be visible before the cart; checkout must be completable on a phone with one hand; no account required to buy (guest checkout).

Primary jobs-to-be-done:
1. "Find a gift that fits him and my budget without knowing his taste." (discovery)
2. "Be confident it will arrive on time and look good." (delivery date, packaging, card)
3. "Build something personal." (custom box)
4. "Pay safely and know what happens next." (payment states, tracking)

## 3. Reference scan (by category, not for copying)

| Category | What it teaches | What not to take |
|---|---|---|
| Premium menswear and grooming e-commerce | Restrained product-first layout, large photography, quiet navigation, generous whitespace | Uniform identical card grids with the same radius and shadow everywhere |
| Craft spirits, tobacco-accessory and coffee packaging | Dark packaging with a single spot colour; typographic confidence; labelled boxes as objects | Heavy distressed textures, faux-vintage badges |
| Leather goods and watch brand sites | Editorial pacing: one object, one idea per screen; material close-ups | Gold or metallic accents (outside the black/red brief) |
| Luxury gift concierge and hamper services | Occasion-led navigation, reassurance copy, gift-card/message step | Pastel, floral, ribbon-heavy visuals (wrong for the audience) |
| Tool, outdoor and industrial brands | Condensed heavy sans headlines, strong grid, hard edges, real utility | Rugged cosplay (camo, grunge) |
| Marketplace gift-finders | Question-by-question funnels that end in a short, curated list | Dozens of unlabeled filters, infinite scroll without orientation |

Anti-patterns to avoid (AI/template tells): purple gradients, glows, gradient text, emoji labels, glossy blobs, tracked-out uppercase labels above every heading, accent colour on one headline word, identical rounded cards with identical soft shadows, numbered "01/02/03" markers on non-sequential content, generated hero imagery.

## 4. Market and localisation considerations

- Azerbaijani Latin alphabet: ə Ə ğ Ğ ı İ ö Ö ş Ş ç Ç ü Ü. Case mapping matters: `i` uppercases to `İ`, `ı` to `I`. Never rely on `text-transform: uppercase` without `lang="az"` on the element; avoid uppercase UI text entirely (only the logotype is uppercase and it is an SVG/outlined asset).
- Currency: AZN, symbol ₼, format `49,90 ₼` (comma decimal, symbol after). Use `Intl.NumberFormat("az-Latn-AZ", { style: "currency", currency: "AZN" })`.
- Phone and address: Azerbaijani formats; city plus district fields; delivery windows (business decision, placeholder).
- Russian or English UI may follow later: layouts must tolerate +30% text length; no text baked into images.
- Payment methods and cash-on-delivery availability are open business questions. The UI spec shows payment-method choice as a data-driven list.

## 5. Design principles

1. **Buyer first.** Every screen answers "will this suit him, will it arrive, can I afford it" before decoration.
2. **One bold move per screen.** The arch, the display headline, or the red action. Everything else is quiet.
3. **Hard edges, one soft shape.** Small radii everywhere; the arch is the only large curve and always means "an object worth opening" (gift box, hero, category entry).
4. **Red means act or attention.** Ember red is reserved for the primary action, sale/price-change, and active step. Never decorative fills.
5. **Dark frames, light content.** Header, hero, footer, and builder stage are dark (the cave); browsing and reading happen on a light stone surface for photo accuracy and long-text comfort.
6. **Honest structure.** Dividers, numbers, and labels appear only where they carry information (steps in checkout are numbered because they are a sequence; categories are not).
7. **Variable content by design.** Categories, filters, attributes, and counts are admin-configurable; every pattern must work with 1 and with 40 items.
8. **Accessible by default.** WCAG 2.2 AA, 44px touch targets on the storefront, visible focus, reduced motion respected, no colour-only meaning.
9. **Admin is a tool, not a showcase.** Same tokens, denser, no decorative dashboards; every control does something real.

## 6. Open questions for the owner (record in backlog)

1. Is guest checkout allowed, or is registration mandatory? (Design assumes guest checkout is allowed.)
2. Delivery: zones, fees, time slots, same-day, pickup points? (Placeholders used.)
3. Payment methods and cash on delivery? Card sandbox only for now.
4. Custom box: fixed box sizes, item-count limits, personalised card/engraving? (Spec uses configurable sizes and an optional card message.)
5. Gift wrapping and message card as paid add-ons?
6. Legal entity details, VOEN, return/exchange policy, privacy policy text (placeholders marked `[[...]]` in specs).
7. Brand assets: does the owner already own a logo? (This design proposes a wordmark; replaceable.)
8. Occasion list (birthday, anniversary, New Year, Novruz, and so on) and recipient relationship list: admin-configurable; seed values are demonstration only.
