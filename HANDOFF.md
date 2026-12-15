# MAĞARA — Session Handoff (compact current state)

> Read this first. History: `docs/archive/HANDOFF-2026-12-10-pre-optimization.md`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Product handoff: session #14, ended 2026-12-15. Claude team sync: 2026-12-15.

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in dev/tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. AI search/RAG out of scope until authorized. Architecture: `docs/architecture/overview.md`; milestones: `docs/product/backlog.md`.

## 2. Current milestone
M1 complete. **M2 (Catalog) in progress.** Plan `docs/architecture/m2-catalog-admin-plan.md` (D1-D10). Backend slices done and pushed: 1 categories/brands (MG-094), 2 attributes/options (MG-095), 3 media upload with `sharp` (MG-112, hardened MG-115; security-reviewed). Admin UI spec `docs/design/admin-catalog.md` (MG-113); implemented F0-F5 (F5 categories tree MG-119, QA e2e green): shared components, "Kataloq" nav, breadcrumb, brands (MG-114, MG-116), attributes screen (MG-117), attribute options (MG-118); both verified by QA. Storefront beyond home/auth does not exist yet (menu links 404 until M2-M4).

## 2b. Earlier (pushed through `760b322`)
Motion Revision 4 (`docs/design/motion.md`) MG-107/108. **The stone cursor is TEMPORARILY on the hero `/hediyye-qutulari` CTA**: move it to the real gift-box promo surface when built (owner approved cursor only there). Owner should click-test the cursor.

## 3. Next steps (exact)
1. **Admin UI F6** (e2e/axe pass, `docs/design/admin-catalog.md` section 7); F5 done. F5 follow-up done (`17f30ef`: reorder toggle only when a parent has 2+ children); remaining: delete focus to next row link. Per-slice e2e already include axe at 320/768/1024; F6 leftover is only a cross-area keyboard-only pass and screen reader notes. Frontend-engineer writes code and unit/component tests only; QA runs e2e and the 5-width screenshot sweep (LES-025). Resume the same agent via SendMessage for fix rounds; do trivial cosmetic or test-assertion fixes yourself.
2. **Backend slices 4 inventory (MG-120) and 5 products/variants (MG-121) are DONE and pushed (`f446edd`)**, reviewed; security reviewed step-up hunks (LOW only). `*.pg.test.ts` for products never run (needs Docker `test:pg`): run before M2 closes. Next: ui-ux-designer spec for products, media and inventory admin screens (extend `docs/design/admin-catalog.md`), then frontend slices, then storefront S2.6-S2.8 and demo seed. Backlog: UX.1 longer curtain, UX.2 stone cursor on nav tabs (`docs/product/backlog.md` Polish backlog).
3. Media follow-ups (security review): devops task for Caddy `/media` (idle/total request timeouts, deny `/.tmp/*`) and the media volume; body-read deadline with AbortSignal in `readBodyBytes` (SEC-11 TODO) and Idempotency-Key; D10 dev `/media/*` handler.
4. UI follow-ups: double Escape on a nested dialog can close the outer native dialog in Chrome (close watcher; check unsaved data is not lost); e2e fixture role with `catalog.read` but not `catalog.write`; skeleton inset; `api-contracts.md` §5.4 edits; DBA review of brand facet; MG-095 LOW note (unit error pointer).
5. Local run: `npm run dev` (no `-H`), PGlite in `.data/`; site `http://localhost:3000`, admin `http://admin.localhost:3000/admin/giris`. Node scripts need `node --env-file=.env ...`. The Docker stack is production-shaped: not for local dev. Owner has an Owner account; `staff:recover` for a lost password.
6. Lessons: LES-025..029 recorded (next LES-030). Queued drafts: MG-089, MG-114, MG-117 (layout-switching editor remount drops input: latch layout, guard row switch); batch-curate at 5. New verified fixes go to skills-engineer via `lesson-curation` with `Applies to`/`Level`.
7. CI verified only through `61a1de9`; check CI for later pushes. Be economical (weekly limit).
8. Before ending: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 4. Working state
`main` pushed, tree clean except `next-env.d.ts` flips (Next rewrites it: `git restore` it, never commit). Keep MG-022 open. Never import tests from `src`. `.gitignore` `media/` is now anchored `/media/`. Register admin route factories in `tests/integration/staff/admin-route-declarations.test.ts` and `tests/helpers/staff.ts`. Subagents cannot edit guard paths (hooks, settings, CLAUDE.md): Team Lead edits under an `in_progress` task owning them. e2e uses fixed port 3100: one e2e/dev server at a time; subagents stop servers they start.

## 5. Model and routing policy
19 roles (mobile kept, unused); skills per `.claude/hooks/skill-policy.json`. Lead Sonnet/medium; decide high-stakes Opus planning without asking and record escalation. Default effort for admin work (no high effort; high was only for MG-107/108 at owner request). Five dispatches per task/role. `maxTurns` 60 (owner kept); resume with SendMessage. Frontend and UX: `ui-ux-pro-max`, `unslop`.

## 6. Verification status
Last full run: lint, typecheck, i18n clean; `npm test` 1141 passed (40 skipped, 2 todo); full Playwright 192 passed; hook tests 731/0. MG-118: attribute-options, attributes and catalog e2e 35 passed. Rerun full suites and `test:pg` before M2 closes.

## 7. Blockers and decisions
- Business questions Q-01..Q-33 on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11.
- Custom cursor only on the gift-box promo surface (supersedes motion.md Revision 3 section 4); log in `DECISIONS.md` when built.
- Global `~/.claude/settings.json` has `model: opus`; project overrides; do not edit it. Agents never read or write `.env`.

## 8. Owner preferences (keep)
Each agent call costs ~60k startup tokens: fewer calls; Team Lead does small fixes itself. Synced claude.ai plugins (engineering, headless, design, figma) disabled 2026-12-15. Playwright's build can break the owner's dev server and two dev servers on one PGlite fail: one at a time; a stale dev DB needs the migrate script (stop dev first).
Azerbaijani only to owner; no routine approval prompts; short file-targeted agent prompts; verifiers get changed hunks only; security-engineer only for risk areas; no re-verify after LOW fixes; Team Lead pushes verified green work (non-force) without asking; inline `owned_paths`; task file before dispatch; frontend/QA self-detect UI defects (LES-025); fast progress; admin design is not high priority (no high effort).

## 9. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs`.
