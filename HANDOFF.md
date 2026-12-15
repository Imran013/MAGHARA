# MAĞARA — Session Handoff (compact current state)

> Read this first. History: `docs/archive/HANDOFF-2026-12-10-pre-optimization.md`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Product handoff: session #14, updated 2026-12-15 (after slices 4-5).

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in dev/tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. AI search/RAG out of scope until authorized. Architecture: `docs/architecture/overview.md`; milestones: `docs/product/backlog.md`.

## 2. Current milestone
M1 complete. **M2 (Catalog) in progress.** Plan `docs/architecture/m2-catalog-admin-plan.md` (D1-D10).
- **Backend: all five slices done and pushed** (through `f446edd`): categories/brands (MG-094), attributes/options (MG-095), media with `sharp` (MG-112/115, security-reviewed), inventory (MG-120), products/variants (MG-121; step-up hunks security-reviewed, LOW only).
- **Admin UI done:** F0-F5 (shared components, "Kataloq" nav, brands, attributes, options, categories); QA e2e green. Spec `docs/design/admin-catalog.md` covers only those three areas.
- **Not built:** admin screens for products, media, inventory (no spec yet); storefront beyond home/auth (menu links 404 until M2-M4).
- **Stone cursor is TEMPORARILY on the hero `/hediyye-qutulari` CTA** (`docs/design/motion.md` Rev. 4); owner also wants it on header nav tabs (UX.2). Owner should click-test.

## 3. Next steps (exact)
1. **Admin products UI F6-F12 done and verified** (MG-123..128, 130..133; MG-129 QA task stays open: hook forbids self-verification, needs an independent verifier or mark done by owner decision). e2e `tests/e2e/admin-products.spec.ts` 12/12 green (Team Lead reran), admin unit 236, lint/typecheck clean. Dev `/media/*` handler built (D10, `src/app/media/`, security-reviewed, no findings; optional `realpath` hardening skipped). Non-blocking leftovers: unviewed shots (conflict-banner, create-errors, list states, media/upload at 320/1440); variant dialog is a modal not drawer; stock-0 note not a link; blob `<img>` lint warning; backend lacks separate name/slug publish pointers and stable media-upload 422 codes; staff name missing in movements drawer. Owner rule: CSS/layout fixes go to frontend-engineer with real Playwright + screenshot verification, not Team Lead.
2. Storefront S2.6-S2.8 plus a demo seed so pages look filled (owner shows design locally; no prod).
3. Before M2 closes: `test:pg` (Docker) incl. `products.pg.test.ts` (never run); full `npm test`, Playwright, lint, typecheck.
4. Backlog (`docs/product/backlog.md` "Polish backlog"): UX.1 curtain holds longer; UX.2 stone cursor on nav tabs (confirm footer).
5. Media follow-ups: devops Caddy `/media` (timeouts, deny `/.tmp/*`) and volume; `readBodyBytes` deadline (SEC-11 TODO); D10 dev `/media/*` handler.
6. UI follow-ups: delete focus to next row link (categories); nested dialog double Escape; e2e fixture role with `catalog.read` only; `api-contracts.md` §5.4 edits (incl. MG-120 deviations: 201 `{item,movement}`, list order available asc, variant-bound only); DBA review of brand facet.
7. Local run: `npm run dev` (no `-H`), PGlite in `.data/`; site `http://localhost:3000`, admin `http://admin.localhost:3000/admin/giris`. Scripts need `node --env-file=.env ...`. Docker stack is production-shaped, not for local dev. `staff:recover` for a lost password.
8. Lessons: LES-025..029 recorded (next LES-030). Queued drafts: MG-089, MG-114, MG-117, MG-121, MG-130 (dialogs inside a parent form nest forms; bodyless POST to JSON-only API = 415; both only caught by real-browser e2e; confirm after QA rerun) (kind-specific DB constraints need explicit mapping; set-replace writes insert before delete). Curate at 5 via skills-engineer. CI verified only through `61a1de9`.
9. Before ending: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 4. Working state
`main` pushed; tree clean except `next-env.d.ts` flips (`git restore`, never commit). Keep MG-022 open. Never import tests from `src`. Register admin route factories in `tests/integration/staff/admin-route-declarations.test.ts` and `tests/helpers/staff.ts`. Subagents cannot edit guard paths; create task files with Write (not shell); `security_risk` is `low|standard|critical`. e2e uses port 3100: one e2e/dev server at a time.

## 5. Model and routing policy
19 roles; skills per `.claude/hooks/skill-policy.json`. Lead Sonnet/medium; no high effort for admin work. Five dispatches per task/role. `maxTurns` 60; resume with SendMessage. Frontend/UX: `ui-ux-pro-max`, `unslop`.

## 6. Verification status
Last full run (before slices 4-5): lint, typecheck, i18n clean; `npm test` 1141 passed; Playwright 192 passed; hooks 731/0. Since: catalog-products + taxonomy + inventory + staff integration 292 passed (11 skipped, pg); admin components 58; categories e2e 12. Rerun all before M2 closes.

## 7. Blockers and decisions
- Q-01..Q-33 on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11.
- Cursor scope: gift-box promo surface (+ nav tabs when UX.2 built); log in `DECISIONS.md`.
- Global `~/.claude/settings.json` has `model: opus`; project overrides; do not edit. Never read or write `.env`.

## 8. Owner preferences (keep)
Fewer agent calls (~60k startup tokens each); Team Lead does small fixes itself; owner noted Team Lead token use is high: suggest `/clear` at task boundaries. Azerbaijani only to owner; no routine approval prompts; short file-targeted prompts; verifiers get changed hunks only; security-engineer only for risk areas; no re-verify after LOW fixes; Team Lead pushes verified green work (non-force) without asking; inline `owned_paths`; task file before dispatch; frontend/QA self-detect UI defects; "stay on plan, full speed".

## 9. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs`.
