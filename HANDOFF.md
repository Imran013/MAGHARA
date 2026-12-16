# MAĞARA — Session Handoff (compact current state)

> Read first. History: `docs/archive/`, `git log`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Updated 2026-12-16 (M5 started).

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in dev/tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. Architecture: `docs/architecture/overview.md`; milestones: `docs/product/backlog.md`.

## 2. Current state: M4 gift boxes
M1 and M2 done. Initial design pass and UX polish done. M4 delivered through MG-159, all QA-verified and pushed: packaging/gift box schema (migrations 0011, 0012), admin APIs and screens (`/admin/qablasdirma`, `/admin/hediyye-qutulari`), public boxes API, storefront boxes list/detail, custom box builder API and UI (`/oz-qutunu-yarat`, `/build-your-box`; spec `docs/design/box-builder.md`).

Guided gift discovery (S3.5, S3.6) done and pushed, MG-160..162: migration 0013, admin/public APIs, `/hediyye-tap` + `/en/find-a-gift`, admin `/admin/hediyye-tap`, demo seed via `db:seed:demo`. db and staff scripts now load `.env`.

## 3. Next steps (exact)
**M5 in progress** (update often: usage limit near).
- MG-169 schema (migrations 0014-0016, courier demo seed): QA passed, committed. LOW accepted: `order_line_children` can be inserted into a committed order.
- MG-170 cart API + delivery admin/quote: QA passed, committed. Open: guest cart creation has no rate limit; guest-cart login merge goes into the M5 security check; real-PostgreSQL concurrency untested.
- MG-171 checkout/placement/reservation/expiry: QA passed, committed. Open: expiry uses an in-process timer (pg-boss not installed); pickup order not tested end to end; one unit test flaked once.
- MG-172 storefront cart+checkout UI: QA findings fixed, committed. Accepted: cart and header count stay until M6 payment. Gaps: no city list, no cart images, custom box not editable from cart, restricted order not tested end to end with real data.
- Next: MG-173 admin delivery screen (narrow task, exact Read first list), then QA + security-engineer milestone check (verification-checklist M5: public checkout, order cookie, admin transition, cart login merge).
- Payments are M6; COD disabled, so M5 orders stay `pending_payment` until expiry. Delivery interim: courier/Baku/0.00 [DEMO] (Q-04).
- Later: hardening follow-ups below; M6 payments; M3 (search as RAG) last. M7: anonymisation may null `order_lines.gift_message`.
2 lesson drafts still queued (MG-114, MG-151 lack verified_fix evidence).

Owner UI review done (MG-163, MG-164): no text underlines anywhere (owner rule), club cursor on cards, demo packaging and gift boxes via `db:seed:demo`. MG-165 aligned builder card buttons. **Full e2e is green (MG-166..168): 387 passed, 3 skipped.** `admin-products.spec` 1024px stock dialog timed out once in a full run (flaky).

Discovery follow-ups: admin lacks preview, publish versioning, option images, step active toggle; an already-seeded demo flow is not replaced (archive+delete, reseed); `GET /discovery*` has no rate limit (same as `/products`); gift boxes in results untested; one unexplained unit-test failure in a single `npm test` run (rerun green).

Follow-ups: builder final button disabled until M5 cart; builder has no per-line price or numbered pages (API), filters simplified, 200% zoom untested; packaging admin has no media picker and no pagination; box picker lists published products only; a published box may keep a later-archived component (storefront shows unavailable); no age-gating for box components; box detail API has no `alternates` (no hreflang); box names ellipsized at 320/375, orphan "/" breadcrumb at 320; flaky `tests/e2e/admin/packaging.spec.ts` overflow at 768/1024 under parallel load; full e2e suite not run after MG-159 (builder + storefront-listing specs: 36/36); new AZ copy and footer "Nümunə mətn" pages await owner review; owner's dev DB may need the new migrations. MG-089, MG-114 open. No Excel product import exists: owner will prepare files (SKU per row, images in a separate folder named in the file).

Local run: `npm run dev` (no `-H`), PGlite in `.data/`; site `http://localhost:3000`, admin `http://admin.localhost:3000/admin/giris`. `staff:recover` for a lost password.

## 4. Working state
`main` pushed, tree clean. `next-env.d.ts` flips: `git restore`, never commit. **Owner: do NOT use Opus for any agent**; agent reports max ~120 words. Push only as plain standalone `git push` (chained commands trigger a prompt hook); no force. Never import tests from `src`. Register admin route factories in `tests/integration/staff/admin-route-declarations.test.ts` and `tests/helpers/staff.ts`. Subagents cannot edit guard paths; create/edit task files with Write/Edit; bugfix tasks need `lesson_class`; `security_risk` is `low|standard|critical`. e2e uses port 3100: one e2e/dev server at a time (PGlite single writer: stop `next dev` before seed). Before ending: `node .claude/team/bin/checkpoint.mjs` must print READY.

## 5. Model and routing policy
19 roles; skills per `.claude/hooks/skill-policy.json`. Lead Sonnet/medium. Five dispatches per task/role. `maxTurns` 60; resume with SendMessage. Frontend/UX: `ui-ux-pro-max`, `unslop`.

## 6. Blockers and decisions
- Q-01..Q-33 on interim defaults (`docs/product/open-questions.md`); re-ask Go-live rows before M11.
- Cursor scope: gift-box promo surface and nav tabs.
- Global `~/.claude/settings.json` has `model: opus`; project overrides; do not edit. Never read or write `.env`.

## 7. Owner preferences (keep)
Real agents for implementation and independent QA (no self-fix beyond trivial; always a task file). Fewer agent calls; short file-targeted prompts; verifiers get changed hunks only; security-engineer only for risk areas; no re-verify after LOW fixes; push verified green work (non-force) without asking; inline `owned_paths`; stay on plan. Suggest `/clear` often.

## 8. Commands
`npm ci` · `npm run lint` · `npm run typecheck` · `npm test` · `npm run test:pg` · `npm run test:e2e` · `npm run build` · `node .claude/team/bin/team-status.mjs [--since YYYY-MM-DD]` · `node .claude/team/bin/checkpoint.mjs`.
