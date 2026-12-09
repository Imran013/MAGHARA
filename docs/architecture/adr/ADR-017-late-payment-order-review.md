# ADR-017 — Late and duplicate payments: record as `paid`, flag the order for review, never auto-confirm

- Status: Proposed · Date: 2026-12-08 · Task: MG-025 · Deciders: software-architect (Team Lead to accept). Closes threat-model AR-2, G-7 and G-8 (SEC-72, SEC-42/49). Amends ADR-006 and `domain-model.md` §4. Builds on ADR-015 item 4. **Security-relevant: security-engineer verification in M6.**

## Context
Today, a verified `paid` event for a payment that is already `expired`, `cancelled` or `failed` (customer paid at the last second; the expiry job ran first; the provider retried) violates the payment status trigger. The event then loops with outcome `error`. The customer's money is captured, but no staff screen shows it. The same happens when an older attempt succeeds after a newer attempt already paid the order (double payment). We must never silently drop money (SEC-72). We also must not silently re-confirm an order whose stock and promotion holds were already released.

## Options
1. **Accept the payment (`→ paid`). Leave the order in its current state. Set a review flag on the order, raise an alert, and let staff resolve it explicitly (reinstate or refund).**
2. Auto-reinstate: re-reserve stock and confirm the order automatically. This fails unpredictably when stock is gone, re-opens promotion limits, and hides an exceptional case from staff.
3. Auto-refund late payments. Not every provider supports refunds via API (Q-03), and the customer may still want the goods.

## Decision
Option 1.
- **Payment transitions (added):** `expired→paid`, `cancelled→paid`, `failed→paid`. They are allowed only from a signature-verified event or a server-side `fetchStatus` result whose amount and currency equal the stored payment (existing rules, `payments_paid_requires_verification_ck`). A late verified success with a **mismatched** amount or currency goes to `failed_verification` (added: `expired|cancelled|failed → failed_verification`). It gets the same alert and the same manual resolution as any other mismatch, so captured money of a wrong amount is not dropped either. The DB allows the transition. The state machine (`src/server/orders/state-machine.ts`) allows it only for provider-sourced inputs, never from an admin transition endpoint.
- **Order handling when a late `paid` is applied (Tx B of the webhook inbox):**
  - Order `pending_payment` (an older attempt succeeded while a retry is open): normal confirm path. The open attempt is cancelled.
  - Order `expired` or `cancelled`:
    - The order status is unchanged. Set `orders.payment_status='paid'`, `review_required_at=now()`, `review_reason='late_payment'`.
    - Stock and promotion holds are **not** re-taken.
    - Write a `payment` status event and the payment event outcome `late_success`.
    - Write security log event `payment.late_success`, which fires an alert (SEC-53).
  - Order already `confirmed`/`processing`/`completed` with another `paid` payment: `review_reason='duplicate_payment'`, same flag, log event and alert. The order is otherwise unchanged.
- **Order review flag:**
  - Columns `orders.review_required_at`, `review_reason` (`late_payment` | `duplicate_payment`), `review_resolved_at`.
  - Open reviews are listed by `GET /admin/orders?review=open`; the admin shows a "Yoxlama tələb olunur" badge.
  - Revenue analytics count an order only when it is `confirmed` or later. A flagged `expired`/`cancelled` order is not revenue unless it is reinstated.
- **Resolution (staff):**
  - `POST /admin/orders/{id}/reinstate` (`orders.update`, `If-Match`, audited). For `late_payment` only. In one transaction:
    - Reserve and convert stock for every line with the conditional `UPDATE` (all-or-nothing; any shortfall → 409 `out-of-stock` and nothing changes).
    - Order `expired|cancelled → confirmed` (new order transitions), set `orders.paid_at`, set `review_resolved_at`, write the status event and the audit row.
    - Promotion redemptions stay `released`. The paid price is honoured, and the usage counter is not re-incremented (documented undercount).
  - Refund through the existing refund endpoint (`payments.refund` + step-up). A full refund of the flagged payment sets `review_resolved_at`.
  - `POST /admin/orders/{id}/review/resolve` (`orders.update`, required `note` ≤ 300, audited) closes any other case (for example, a partial refund agreed with the customer).
- **Fewer late cases:** before the expiry job expires an order with an open online attempt, it calls `fetchStatus` once (10 s timeout). If the provider reports a verified `paid`, the normal confirm path runs. On a timeout or error, the order is expired as before.
- **`failed_verification` exit (G-8, accept-modified):** `POST /admin/payments/{id}/resolve` with `{ to: 'paid' | 'failed', reason }`.
  - Requires `payments.refund` + step-up (≤ 10 min, ADR-018), with `reason` (1–300 chars) stored in the audit row in the same transaction.
  - `to:'paid'` is allowed only when the staff user confirms that the received amount equals the order amount (the DB CHECK still requires `verified_amount_minor = amount_minor`). Any other amount → resolve to `failed` and refund.
  - No extra DB column: the append-only audit row carries the justification.

## Consequences
- + Captured money is always visible, alerted, and resolved by a person. The webhook inbox no longer loops on `error`.
- + No automatic stock or promotion side effects in rare edge cases.
- − Reinstatement is a manual step and may fail on stock. Staff then refund. Promotion usage may undercount by the number of reinstated orders.
- DBA changes: G-7 list in the MG-025 report (transitions, order columns, outcome value, status-consistency checks that allow reinstatement, partial index).
- Backend: state machine, inbox handler, expiry job pre-check, three admin endpoints, alert event.
- Designer: review badge, filter, and reinstate/resolve dialogs (follow-up).

## Revisit when
The chosen provider (Q-03) guarantees authorisation holds that can be voided, or late-payment volume makes manual review costly (then consider auto-reinstate when stock allows).
