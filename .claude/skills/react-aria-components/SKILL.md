---
name: react-aria-components
description: React Aria Components 1.23 patterns for MAĞARA - when to use RAC vs native elements, combobox/select, dialog/modal, menu, listbox, tabs, drag-and-drop reorder, styling render props and data attributes with CSS Modules and design tokens, forms, and keyboard/focus rules. Use when building or reviewing interactive UI components.
---

# React Aria Components (MAĞARA)

Version scope: `react-aria-components` 1.23.0 (ADR-010). Docs: https://react-aria.adobe.com / https://react-spectrum.adobe.com/react-aria/components.html (check the pinned version's page for API names). Styling is CSS Modules + `docs/design/tokens.css`, no Tailwind plugin. Accessibility baseline: `accessibility` skill (WCAG 2.2 AA).

## When to use
- Use native elements first: `<button>`, `<a>`, `<input>`, `<details>`, `<dialog>` where they meet the need. Use RAC where native lacks accessible behaviour: ComboBox/autocomplete, Select with custom popover, Menu, Dialog/Modal with focus management, Tabs, ListBox, GridList/Table with selection, Tooltip, DatePicker, DropZone, drag-and-drop.
- Each RAC component is a client component: `'use client'` in the wrapper file only; wrappers live in `src/ui/` and are the only place app code imports `react-aria-components` from.
- Wrap RAC components once (e.g. `ui/Button.tsx`) applying our tokens/classes; features compose wrappers, not raw RAC.

## Styling with CSS Modules
- RAC sets data attributes for state: `[data-hovered]`, `[data-pressed]`, `[data-focus-visible]`, `[data-selected]`, `[data-disabled]`, `[data-invalid]`, `[data-open]`, `[data-entering]`/`[data-exiting]`, `[data-dragging]`, `[data-drop-target]`. Style via selectors in the module CSS, e.g. `.button[data-pressed] {}`.
- `className` accepts a string or a function of render props for dynamic cases: `className={({ isSelected }) => clsx(styles.tab, isSelected && styles.active)}`; prefer data-attribute selectors over function classes.
- Never remove focus outlines; use `[data-focus-visible]` with token-based ring of >= 3:1 contrast. Respect `prefers-reduced-motion` for entering/exiting animations.
- Targets >= 44x44 CSS px on touch UI (design tokens define it).

## Patterns
- Forms: RAC `TextField` with `<Label>`, `<Input>`, `<Text slot="description">`, `<FieldError>`; use `validationBehavior="aria"` so our Zod/server errors render via `isInvalid` + `FieldError`; native validation off for consistent Azerbaijani messages. Server errors map from RFC 9457 `errors[].pointer` to fields.
- ComboBox: controlled `inputValue` for async search; debounce requests, abort stale ones; `allowsCustomValue` only when intended; announce result count (RAC handles live region when items change). `menuTrigger="focus"` for short lists.
- Dialog/Modal: `ModalOverlay` > `Modal` > `Dialog` with a `<Heading slot="title">`; focus returns to trigger automatically; do not render dialogs conditionally in a way that breaks `DialogTrigger`. Confirm dialogs for destructive actions use `role="alertdialog"`.
- Menu: `MenuTrigger` > `Button` + `Popover` > `Menu`; use `onAction`, not click handlers on items. Menus are for actions; navigation is links.
- Tabs: `Tabs/TabList/Tab/TabPanel` with stable `id`s; sync selected key to URL only if the tab is deep-linkable.
- Table/GridList for admin: RAC `Table` for accessible structure and selection; sorting/paging data comes from TanStack Table state, not RAC. Provide `aria-label`.
- Drag-and-drop reorder (admin): `useDragAndDrop` with `getItems`, `onReorder`; ALWAYS offer a keyboard-accessible alternative path (RAC supports keyboard DnD; also provide move up/down buttons for assistive-tech and touch reliability); persist order via API with optimistic UI and rollback on error; announce results.
- Links: `Link` from RAC needs `RouterProvider` wired to Next's `useRouter` so client navigation works; set it once at the root of client islands.

## Next.js / SSR notes
- Wrap the app with `I18nProvider locale="az"` (react-aria) for correct number/date formatting and collation; keep consistent with next-intl locale. Money formatting stays in our `formatMoney` helper, not RAC.
- SSR works; avoid hydration mismatch by not generating ids manually (RAC uses `useId`). Use `SSRProvider` only if the pinned docs still require it.
- Import only needed components for bundle size; check `next build` client JS per route stays within the budget.

## Pitfalls
- Passing a non-RAC component as a child without `forwardRef`/RAC contexts breaks press/focus; use `Pressable` or `useContextProps` patterns.
- Custom `onClick` on RAC buttons instead of `onPress` (breaks keyboard/touch semantics).
- Icon-only buttons without `aria-label`.
- Popover/overlay z-index conflicts: set a token for overlay layers; the portal container is `document.body`.
- Testing: query by role/name in tests; do not rely on RAC internal DOM structure.
