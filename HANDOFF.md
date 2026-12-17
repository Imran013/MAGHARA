# MAĞARA — Session Handoff (compact current state)

> Read first. History: `docs/archive/`, `git log`. Task files (`.claude/team/tasks/`) and ADRs (`docs/architecture/adr/`, summaries in `.claude/skills/maghara-project-context/DECISIONS.md`) are authoritative; do not duplicate them here.
> Updated 2026-12-17 (M7 in progress).

## 1. Product and stack
Azerbaijani-language e-commerce site for men's gifts (brief: `docs/product/owner-brief.md`). Next.js 16 + TypeScript 6 + PostgreSQL 18 + Drizzle (PGlite in dev/tests), own sessions/staff TOTP/RBAC, Vitest + Playwright + axe. Architecture: `docs/architecture/overview.md`; milestones: `docs/product/backlog.md`.

## 2. Current state: M7 in progress
M1, M2, M4, M5, M6 done; M7 customer APIs done (below); and guided discovery (S3.5-S3.6) done and pushed. History and older open items (M4, M5, discovery, UI follow-ups): `docs/archive/handoff-2026-12-16-m6.md`.

## 3. Next steps (exact)
**M6 done** (MG-176..178, 183..185): sandbox payments, webhooks, reconcile, storefront status/retry, admin `/admin/odenisler` (list, reconcile, refund, re-ask, resolve). Verified incl. PostgreSQL. **Next: M7 accounts and order operations**; M3 (search as RAG) last.

M7 done so far: MG-186 (profile, password, addresses API), MG-187 (account screens), MG-188 (order history, detail, guest lookup API), MG-190 (account deletion API), MG-191 (storefront order history, detail timeline, guest lookup, delete-account UI; QA PASS), MG-192 (admin orders API: list, detail, transitions, cancel; security PASS). MG-193 (`order_notes` migration 0022) and MG-194 (admin notes, reinstate, review/resolve API) verified, security PASS. Remaining M7: S7.4 admin orders screens (frontend, on the MG-192/194 API; render notes as plain text), S7.1 email change, S7.5 delivery status and customer timeline, S7.6 admin customers, S7.7 emails. Open LOW: free-text `order_status_events.reason` is append-only so deletion cannot scrub it; analytics erase seam waits for ADR-021 (M10); cancelling a processing/out-for-delivery order returns stock without stopping the shipment (MG-192); MG-191 lacks a 200% zoom bounds check at 320. Lesson drafts MG-186, 187, 188, 190, 192 queued (>= 5: batch-curate with skills-engineer). Open LOW: staff `reason` free text in reinstate audit/status events. **Next (exact): admin orders screens task (frontend), then S7.1 email change.** Task-file tips: `owned_paths` translations are `src/messages/**`; a resumed subagent may lose its task binding, so redispatch fresh with `Task: MG-NNN`.

Before a live provider: it must honour idempotency keys indefinitely (else query before re-ask); another staff member's identical refund can drop a lost-response key (LOW); capture >5 min after its refund event leaves it `error`; no `initiated_at` index for the admin list; production cannot start without a real provider (Q-03).

Phone testing (MG-180..182): emulation only (`tests/e2e/mobile/`, own config; `MG180_TLS=1` for iPhone). Open LOW at 200% text: builder sticky-bar text under its button at 320, sort value shrinks. Owner to check on a real phone.

MG-179 (verifier findings -> lessons; duplicates not written): LES-035..044 recorded; older-task backfill pending, next MG-032, 054, 055, 057, 058 and MG-049 F3. Lint tests can exceed the 5 s timeout under full load. M7: anonymisation may null `order_lines.gift_message`.

Open from earlier milestones (details in the archive): owner review of new UI and AZ copy; COD disabled (Q-21); delivery interim courier/Baku/0.00 [DEMO] (Q-04); no pg-boss (in-process timers); no admin order screens until M7; MG-089, MG-114 open. Owner UI rule: no text underlines anywhere.

Owner intent 2026-12-17: the DB must hold all logs, audit and customer data usable for the owner's own future models (propensity-to-buy etc.); owner must be able to know customers. Already covered by ADR-021 (`ops.app_log`, consented `analytics.event`, `mg_analytics` role); keep consent gating and erasure in every new customer-data table. Owner will inspect the DB later (DBeaver needs real PostgreSQL via `compose.dev.yaml`; PGlite has no port).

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
