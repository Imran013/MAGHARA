# Lessons: backend

Scope: API endpoints, server logic, validation, authentication flows in code, integrations, background jobs.
Format and rules: see `maghara-lessons-protocol` (record format, routing, verification requirement). IDs are global; take the next ID from `.claude/skills/knowledge-shared/INDEX.md` and add the entry there too.
Cross-cutting lessons are stored in `knowledge-shared`; this file then holds a one-line pointer: `- LES-NNN — <title> (see knowledge-shared)`.
Entries are appended in ascending ID order. Obsolete entries are marked `Status: superseded by LES-NNN` rather than deleted silently.

## Lessons

- LES-008 — Next 16 route handlers: `request.url` carries the server listen host, not the client Host; gate on the `Host` header (full entry: knowledge-security)
- LES-017 — A self-service password reset must never complete on an emailed token alone; refuse without an enrolled second factor and re-check at confirm time (full entry: knowledge-security)
- LES-019 — Multi-realm login hardening: per-realm argon2 slot pools, spike counter in the shared failure path, count-based timing tests (full entry: knowledge-security)
- LES-020 — Mail to an address with unproven ownership must not carry user-supplied profile fields (full entry: knowledge-security)

### LES-026 — Map RESTRICT FK violations by SQLSTATE and compare effective derived values for step-up
- Tags: [backend]
- Date: 2026-12-10
- Task: MG-094
- Component: catalog delete and conditional step-up (`src/server/catalog/shared/errors.ts`, catalog admin API)
- Bug: Deleting a row referenced through a RESTRICT foreign key failed with a raw database error instead of a clean "in use" response.
- Root cause: The RESTRICT violation code differs by engine: SQLSTATE 23001 (restrict_violation, PGlite) versus 23503 (foreign_key_violation, PG). A check on one code misses the other.
- Incorrect approach: Matching only 23503. Also, step-up was decided from the touched flags, not from the effective values after the change.
- Verified solution: `errors.ts` treats both 23503 and 23001 as "referenced" and maps them to 409 in-use. Step-up compares the effective derived values (view output) before and after the change.
- Prevention: Match both restrict codes wherever a RESTRICT FK is mapped. Decide step-up on effective derived values (for example a flag inherited from an ancestor, or a reparent that enables sales), not only on the fields the request touched. Test the reparent and ancestor-clear cases.
- Regression test: not named in the MG-094 task file; add the path when the Team Lead confirms it.
- Files: `src/server/catalog/shared/errors.ts`
- Verified by: code-reviewer PASS (MG-094, 2026-12-10). The security-engineer MEDIUM-1 (reparent bypassed step-up) was returned as changes_requested; the final pass is not yet in the task log.

### LES-032 (pointer) — A bodyless POST to a JSON-only route returns 415; send `{}` with a JSON content-type
Full entry: `knowledge-shared/LESSONS.md`. Tags: [backend, frontend]. A JSON-only route rejects a POST with no body and no content type with 415; the client must send `{}` with `application/json`.

### LES-035 — Dedupe a provider refund by its provider refund reference, not by the webhook event id
- Date: 2026-12-16
- Task: MG-177
- Component: `src/server/payments/inbox.ts` (refund event application)
- Stage: implementation
- Bug: One external refund was counted twice when the provider delivered it under a second event id.
- Root cause: The refund was deduplicated by event id only, so a different event for the same refund passed the check.
- Incorrect approach: Event-id-only dedupe for money-moving events.
- Verified solution: Match the refund by provider refund reference under the payment row lock; a pending refund is matched by amount; a refund without a reference is flagged to staff instead of counted.
- Prevention: Dedupe any money-moving webhook by the provider's business reference (refund, capture or charge id) under the same row lock, never by event id alone.
- Regression test: `tests/integration/payments/payments.test.ts` — "does not count the event of an already confirmed refund twice" and "counts an external refund once, even under a second event id"
- Files: `src/server/payments/inbox.ts`, `tests/integration/payments/payments.test.ts`
- Verified by: security-engineer (MG-177 verified_fix, concurrent PostgreSQL probe)

### LES-036 — A refund that overtakes its capture must retry, not be dropped as stale
- Date: 2026-12-16
- Task: MG-177
- Component: `src/server/payments/inbox.ts` (event status routing)
- Stage: implementation
- Bug: A refund event that arrived before the paid event was dropped as stale, so the refund was never applied.
- Root cause: The stale-event rule treated "payment not yet captured" the same as an old event.
- Incorrect approach: Dropping any event whose payment status is not yet open or captured.
- Verified solution: Throw "refund before capture" when the payment is not captured yet, so the job retries after the capture is applied; the reconcile path also covers it.
- Prevention: Distinguish an out-of-order event that will become valid (retry) from a genuinely stale one (drop); only the latter may be discarded.
- Regression test: `tests/integration/payments/payments.test.ts` — refund tests (refund before paid)
- Files: `src/server/payments/inbox.ts`, `tests/integration/payments/payments.test.ts`
- Verified by: security-engineer (MG-177 verified_fix)

### LES-037 — An errored payment event must be re-applied under a new event id, not blocked by the stored id
- Date: 2026-12-16
- Task: MG-177
- Component: `src/server/payments/inbox.ts` (event inbox)
- Stage: implementation
- Bug: A payment event that ended in outcome `error` was never re-applied on retry.
- Root cause: The inbox treated the stored event id as already processed, so the retry was skipped as a duplicate.
- Incorrect approach: Deduplicating on the stored event id regardless of its outcome.
- Verified solution: A retry of an errored event is recorded with a new event id when outcome is `error`, so it is applied again.
- Prevention: Dedupe an inbox row only when it reached a successful outcome; a failed row must not block its own re-delivery.
- Regression test: `tests/integration/payments/payments.test.ts` (errored event re-application); `test:pg` run
- Files: `src/server/payments/inbox.ts`, `tests/integration/payments/payments.test.ts`
- Verified by: security-engineer (MG-177 verified_fix, LOW 3)

### LES-041 — A composite product's stock must come from its components through one shared predicate
- Date: 2026-12-16
- Task: MG-181
- Component: catalog public listing, discovery and detail stock filter
- Stage: implementation
- Bug: In-stock composite boxes showed as out of stock and were dropped by the inStock filter.
- Root cause: Stock for a derived (composite) product was read from the variant inventory, which is empty for a composite, so it read as zero.
- Incorrect approach: Each read path (listing, discovery, detail) computing stock with its own query.
- Verified solution: One shared stock predicate used by listing, discovery and detail.
- Prevention: Derive stock for composite products through one shared predicate used by every read path, and test a composite at the public entry points.
- Regression test: tests/integration/catalog-public/box-stock.test.ts (fails on the old code)
- Files: tests/integration/catalog-public/box-stock.test.ts
- Verified by: qa-engineer (MG-181 verified_fix)

### LES-044 — A pending money operation's retry key must live server-side with a re-ask action
- Date: 2026-12-16
- Task: MG-185
- Component: payments refund retry (server-side key storage)
- Stage: design
- Bug: A pending money operation could only be retried with a key held in browser memory, so a reload left the amount reserved forever.
- Root cause: The retry key existed only in client memory, so a page reload lost the only handle on the pending operation.
- Incorrect approach: Client-only idempotency key with no server record.
- Verified solution: Store the key server-side and offer a re-ask action on the existing record, gated by permission and step-up.
- Prevention: Any pending money operation needs a server-side record and a re-ask path that does not depend on client memory.
- Regression test: tests/integration/payments (MG-185 verified_fix)
- Files: tests/integration/payments
- Verified by: qa-engineer (MG-185 verified_fix)

### LES-046 (pointer) — An identity change must void every pending token that restores access through the old identity
Full entry: `knowledge-security/LESSONS.md`. Tags: [security, backend]. On email change, confirm must also void pending password_reset, email_verify and email_change tokens in the same transaction.

### LES-047 (pointer) — A credential change and a login must serialize on the account row; a rehash writes only if the stored hash is unchanged
Full entry: `knowledge-security/LESSONS.md`. Tags: [security, backend]. Login re-reads the account row `FOR NO KEY UPDATE` and issues no session if the stored hash changed; the rehash writes only in that branch.

### LES-049 (pointer) — A client must call the HTTP method the route exports; a mismatch returns 405
Full entry: `knowledge-shared/LESSONS.md`. Tags: [backend, frontend]. Check each client method against the route's exported handlers; POST to a PUT-only route returns 405.

### LES-050 — A client must not derive a total that depends on a server-side, fee-dependent rule; the quote endpoint returns final figures
- Date: 2026-12-17
- Task: MG-214
- Component: checkout quote endpoint (`src/server/checkout/**`, `src/app/api/v1/checkout/**`)
- Stage: design
- Bug: Checkout could not show a correct total for options whose price depended on a server-side, fee-dependent promotion rule.
- Root cause: The rule exists only on the server. The client does not have the inputs needed to compute the total.
- Incorrect approach: Recomputing the total in the client from the cart and the displayed rules.
- Verified solution: The quote endpoint returns final per-option figures. The placement path stays the source of truth.
- Prevention: When a total depends on rules that only the server can evaluate, expose a quote endpoint that returns final figures per option. The client displays them and never recomputes. Placement recomputes server-side.
- Regression test: `tests/integration/checkout/quote-promotions.test.ts`
- Files: `tests/integration/checkout/quote-promotions.test.ts`, checkout quote route under `src/app/api/v1/checkout/**`
- Verified by: team-lead (MG-214; verifier not recorded in the task)
- Pointers: `knowledge-frontend/LESSONS.md`

### LES-051 — A discount's unit (per unit or per line) must be defined once; shown price, cart line and order line must match at quantity above 1
- Date: 2026-12-17
- Task: MG-216
- Component: promotion pricing across storefront price, cart and order lines (`src/server/promotions/**`, `src/server/cart/**`, `src/server/checkout/**`)
- Stage: design
- Bug: At quantity above 1, the shown price, the cart line and the order line disagreed for a fixed discount.
- Root cause: The unit of the fixed discount (per unit or per line) was not defined in one place.
- Incorrect approach: Each surface applied the discount with its own unit.
- Verified solution: The unit is defined once in the shared pricing path and reused by the shown price, cart line and order line.
- Prevention: Define a discount's unit once in the shared pricing path. Test the shown, cart and order amounts at quantity above 1 and assert they are equal.
- Regression test: `tests/integration/promotions/price-consistency.test.ts`
- Files: `tests/integration/promotions/price-consistency.test.ts`, `src/server/promotions/**`, `src/server/cart/**`
- Verified by: qa-engineer (MG-216, QA MEDIUM)
- Pointers: `knowledge-frontend/LESSONS.md`

### LES-054 — Structured-data helpers must omit blank and placeholder values instead of emitting empty strings
- Date: 2026-12-17
- Task: MG-220
- Component: Organization JSON-LD helper `src/server/seo/jsonld.ts`
- Stage: implementation
- Bug: The Organization JSON-LD carried blank strings and `[DEMO]` placeholder contact values when the settings were empty or still demo data.
- Root cause: The helper serialized each settings field without checking whether it was blank or a placeholder.
- Incorrect approach: Passing settings through unfiltered, so empty and demo values reached the page markup.
- Verified solution: A value guard keeps only non-blank strings that do not start with `[DEMO]`; the helper omits every other field.
- Prevention: Before emitting structured data, drop blank and placeholder values from every field, and test both the empty-settings case and the placeholder case.
- Regression test: `tests/integration/seo/seo.test.ts::omits [DEMO] placeholders`; `tests/integration/seo/seo.test.ts::omits blank contact values as well as [DEMO] placeholders`
- Files: `src/server/seo/jsonld.ts`, `tests/integration/seo/seo.test.ts`
- Verified by: qa-engineer (MG-220 verified_by); seo-engineer finding, fixed with tests (15/15)
