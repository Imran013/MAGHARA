# ADR-010 — CSS Modules + design tokens, React Aria Components, next-intl (`az`), Markdown content

- Status: Accepted (see DECISIONS.md) · Amended by ADR-019 (MG-025, proposed), ADR-022 (MG-032, proposed: `en` locale, `as-needed` prefix) · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept); visual decisions belong to ui-ux-designer (MG-013)

## Context
The UI/UX Designer delivers framework-agnostic tokens (`docs/design/tokens.css`, `tokens.json`) and component specs; the site must not look templated, must meet WCAG 2.2 AA, and must stay within tight JS budgets. Only Azerbaijani at launch, but i18n-ready. Admin edits rich text for pages.

## Options
- Styling: **CSS Modules + CSS custom properties from tokens** (zero runtime, no extra dependency, full design control) vs Tailwind CSS 4 (fast, but utility-class drift away from the token spec and a common "template" aesthetic risk) vs CSS-in-JS runtime (bad for RSC/perf).
- Interactive primitives: **React Aria Components** (Adobe; strongest a11y/i18n behaviour, unstyled, keyboard/focus management) vs Radix Primitives (good, slower maintenance cadence) vs hand-rolled (a11y risk).
- UI kits (MUI, shadcn/ui): rejected for the storefront — generic look; admin uses the same in-house components for consistency.
- i18n: **next-intl 4** (App Router native, ICU messages, server-side) vs hand-rolled dictionary.
- Rich content: **Markdown (markdown-it, `html: false`)** vs WYSIWYG HTML (sanitisation burden, XSS surface) vs block editor (scope).

## Decision
- **CSS Modules** per component; global `tokens.css` copied from `docs/design/` into `src/styles/tokens.css` (a CI check keeps them identical); no hardcoded colours/spacings in modules (stylelint is optional later; code review enforces).
- **React Aria Components 1.23.0** for dialogs, menus, listbox/select, combobox (search suggestions), tabs, number fields, date pickers, drag-and-drop ordering in admin.
- **TanStack Table 9.3.1** (headless) for admin data tables. Charts in admin analytics: hand-built SVG components (no chart library unless the frontend engineer justifies one in a PR).
- **next-intl 4.16.4**: locales `['az']`, default `az`, no locale prefix in URLs now (`localePrefix: 'never'`); messages in `src/messages/az.json`; when a second locale is added, switch to `as-needed` (az unprefixed, others prefixed) — an SEO-reviewed change. All UI text through `t()`; formatting of money/dates through shared helpers (ADR-013).
- **Fonts:** self-hosted files (from `@fontsource/*` npm packages or designer-provided open-licence files) via `next/font/local`; `next/font/google` forbidden (network + privacy).
- **Content:** Markdown with markdown-it 15.0.3 (`html: false`, `linkify: true`, links get `rel="noopener"`; external links `nofollow` configurable). Homepage blocks are typed JSON validated by Zod.
- Client JS budget: storefront route initial JS ≤ 170 KB gzip; prefer Server Components; client components only for interactivity.

## Consequences
- + Full design fidelity to the tokens; minimal runtime; strong a11y defaults.
- − More hand-written CSS than utility frameworks; mitigated by token discipline and component library in `src/components/ui/`.
- Follow-up: skills for React Aria Components and next-intl (see `skill-gaps.md`).

## Revisit when
A second locale is launched, or the designer's system proves unworkable without a utility framework.
