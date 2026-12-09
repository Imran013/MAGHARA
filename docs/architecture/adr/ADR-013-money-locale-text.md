# ADR-013 — Integer qəpik AZN, `az` locale, Azerbaijani text normalisation

- Status: Proposed · Amended by ADR-022 (MG-032, proposed: `en` content populated, per-locale normalisation) · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept)

## Context
Store currency is AZN (1 manat = 100 qəpik); UI language Azerbaijani only at launch; correct totals, discounts, and searches depend on consistent money and text handling across DB, server, and UI.

## Decision
**Money**
- All amounts are integers in qəpik (`amountMinor`) in DB, server, and API; never floats. API shape `{ "amountMinor": 12350, "currency": "AZN" }`.
- One `Money` module (`src/server/pricing/money.ts`) for add/subtract/multiply-by-quantity/percentage; percentage discounts round half-up per line; order-level discounts are allocated to lines proportionally with the largest-remainder method so line sum equals the order discount exactly.
- Tax: prices are entered and displayed as final gross prices; `tax_rate` setting optional (Q-06); if enabled, tax is derived from gross per line and stored on order lines.
- Currency column stored on prices/orders (`'AZN'` check constraint) for future multi-currency; no conversion logic now.
- Display via `Intl.NumberFormat('az-AZ', { style: 'currency', currency: 'AZN' })` wrapped by `formatMoney()`; the designer may override the presentation (symbol ₼ placement) in that single function.

**Locale and time**
- `<html lang="az">`; messages via next-intl; all timestamps `timestamptz` (UTC) and displayed in `Asia/Baku`; business-day boundaries (analytics, promotion windows) computed in `Asia/Baku`.
- Phone numbers normalised to E.164 (`+994…`); validation for Azerbaijani mobile formats with a clear error message.
- Translatable content (product/category/box/page names, descriptions, slugs, SEO fields, attribute and option labels) is stored locale-keyed (DBA chooses translation tables or a locale column); only `az` is populated and required.

**Text**
- `normalizeAz(text)`: NFC → Azerbaijani-aware lowercase (`İ`→`i`, `I`→`ı`) → fold `ə→e, ş→s, ç→c, ğ→g, ı→i, ö→o, ü→u` → strip other diacritics → collapse non-alphanumerics to single spaces. Used for search documents, queries, and duplicate checks.
- `slugifyAz(text)`: `normalizeAz` → ASCII `[a-z0-9-]`, max 80 chars; slugs editable in admin, unique per entity scope; old slugs kept as redirects (301) when changed.

## Consequences
- + No rounding drift; identical behaviour in tests and production; search matches how people type.
- − Every arithmetic path must use the `Money` module; enforced by review and property tests.

## Revisit when
Multi-currency or a second locale is introduced.
