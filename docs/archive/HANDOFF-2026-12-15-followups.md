# Archived follow-ups (2026-12-15)

2b. Admin products leftovers (non-blocking): variant dialog is a modal not drawer; stock-0 note not a link; blob `<img>` lint warning; backend lacks name/slug publish pointers and stable media-upload 422 codes; staff name missing in movements drawer. Owner rule: CSS/layout fixes go to frontend-engineer with real Playwright + screenshots, not Team Lead.

5. Media follow-ups: devops Caddy `/media` (timeouts, deny `/.tmp/*`) and volume; `readBodyBytes` deadline (SEC-11 TODO); D10 dev `/media/*` handler.

6. UI follow-ups: delete focus to next row link (categories); nested dialog double Escape; e2e fixture role with `catalog.read` only; `api-contracts.md` §5.4 edits (incl. MG-120 deviations: 201 `{item,movement}`, list order available asc, variant-bound only); DBA review of brand facet.

## 6. Verification status
Last full run (before slices 4-5): lint, typecheck, i18n clean; `npm test` 1141 passed; Playwright 192 passed; hooks 731/0. Since: catalog-products + taxonomy + inventory + staff integration 292 passed (11 skipped, pg); admin components 58; categories e2e 12. Rerun all before M2 closes.

