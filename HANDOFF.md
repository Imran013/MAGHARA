# MAĞARA — Session Handoff (compact current state)

> Read first. History: `docs/archive/`, `git log`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Updated 2026-12-16 (M5 done).

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in dev/tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. Architecture: `docs/architecture/overview.md`; milestones: `docs/product/backlog.md`.

## 2. Current state: M6 done
M1 and M2 done. Initial design pass and UX polish done. M4 delivered through MG-159, all QA-verified and pushed: packaging/gift box schema (migrations 0011, 0012), admin APIs and screens (`/admin/qablasdirma`, `/admin/hediyye-qutulari`), public boxes API, storefront boxes list/detail, custom box builder API and UI (`/oz-qutunu-yarat`, `/build-your-box`; spec `docs/design/box-builder.md`).

Guided gift discovery (S3.5, S3.6) done and pushed, MG-160..162: migration 0013, admin/public APIs, `/hediyye-tap` + `/en/find-a-gift`, admin `/admin/hediyye-tap`, demo seed via `db:seed:demo`. db and staff scripts now load `.env`.

## 3. Next steps (exact)
**M5 done** (MG-169..175): cart, delivery, checkout, reservation/expiry, storefront and admin UI; security check VC-M5-01..09 passed, guest-cart limit added (30/h/IP, purge job). COD disabled, so orders stay `pending_payment` until expiry; cart and header count stay until M6 payment. Delivery interim: courier/Baku/0.00 [DEMO] (Q-04).

**M6 done** (MG-176..178, 183..185): sandbox payments, webhooks, reconcile, storefront status/retry, admin `/admin/odenisler` (list, reconcile, refund, re-ask, resolve). Verified incl. PostgreSQL. **Next: M7 accounts and order operations**; M3 (search as RAG) last.

Before a live provider: it must honour idempotency keys indefinitely (else query before re-ask); another staff member's identical refund can drop a lost-response key (LOW); capture >5 min after its refund event leaves it `error`; no `initiated_at` index for the admin list; production cannot start without a real provider (Q-03).

Phone testing (MG-180..182): emulation only (`tests/e2e/mobile/`, own config; `MG180_TLS=1` for iPhone). Open LOW at 200% text: builder sticky-bar text under its button at 320, sort value shrinks. Owner to check on a real phone.

MG-179 (verifier findings -> lessons; duplicates not written): LES-035..042 recorded; older-task backfill pending, next MG-032, 054, 055, 057, 058 and MG-049 F3. Lint tests can exceed the 5 s timeout under full load. M7: anonymisation may null `order_lines.gift_message`.

M5 open items: expiry uses an in-process timer (pg-boss not installed); pickup order and real age-restricted order not tested end to end; no checkout city list, no cart images, custom box not editable from cart; delivery rates have no active flag; `order_line_children` insertable into a committed order (LOW); cart purge/order race at the expiry instant (LOW); owner review of the new UI and AZ copy.
2 lesson drafts plus the MG-177 fix queued (MG-114, MG-151 lack verified_fix evidence).

Owner UI review done (MG-163, MG-164): no text underlines anywhere (owner rule), club cursor on cards, demo packaging and gift boxes via `db:seed:demo`. MG-165 aligned builder card buttons. **Full e2e is green (MG-166..168): 387 passed, 3 skipped.** `admin-products.spec` 1024px stock dialog timed out once in a full run (flaky).

Discovery follow-ups: admin lacks preview, publish versioning, option images, step active toggle; an already-seeded demo flow is not replaced (archive+delete, reseed); `GET /discovery*` has no rate limit (same as `/products`); gift boxes in results untested; one unexplained unit-test failure in a single `npm test` run (rerun green).

Follow-ups: builder has no per-line price or numbered pages (API), filters simplified, 200% zoom untested; packaging admin has no media picker and no pagination; box picker lists published products only; a published box may keep a later-archived component (storefront shows unavailable); no age-gating for box components; box detail API has no `alternates` (no hreflang); box names ellipsized at 320/375, orphan "/" breadcrumb at 320; flaky `tests/e2e/admin/packaging.spec.ts` overflow at 768/1024 under parallel load; full e2e suite not run after MG-159 (builder + storefront-listing specs: 36/36); new AZ copy and footer "Nümunə mətn" pages await owner review; owner's dev DB may need the new migrations. MG-089, MG-114 open. No Excel product import exists: owner will prepare files (SKU per row, images in a separate folder named in the file).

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
