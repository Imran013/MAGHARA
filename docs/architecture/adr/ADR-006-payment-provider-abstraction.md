# ADR-006 — Payment provider interface with a sandbox adapter

- Status: Accepted (see DECISIONS.md) · Amended by ADR-017, ADR-019 (MG-025, proposed) · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept). **Security-relevant: security-engineer review of webhook verification and state transitions.**

## Context
The payment provider is not chosen (Q-03). The brief requires online payment integration, a sandbox until merchant credentials exist, and no fabricated successful payments. Azerbaijani gateways typically use a hosted payment page with redirect and a server callback; card data must never touch our servers (keeps PCI DSS scope at SAQ A).

## Options
1. **Provider-neutral `PaymentProvider` interface (hosted page + webhook + status query + optional refund), sandbox adapter implemented now, real adapter added when the provider is chosen.**
2. Integrate one specific provider's public test environment now. Picks a vendor before the owner decides; test credentials still need registration.
3. Defer payments entirely. Blocks checkout and order flows testing.

## Decision
Option 1 (interface in `overview.md` §6):
- Hosted/redirect flow only; no card fields on MAĞARA pages; no card data stored or logged.
- State changes only from (a) a verified webhook event or (b) a server-side `fetchStatus` call (reconciliation job). Browser return URLs never change state.
- Every event: signature verified, deduplicated by `(provider, eventId)`, amount and currency compared with the stored payment, applied through the order state machine in one transaction, raw payload stored redacted for audit.
- **Sandbox adapter** (`PAYMENT_PROVIDER=sandbox`): local test page with explicit "TEST" labelling and Approve/Decline/Cancel/Timeout; delivers HMAC-signed events through the same verification path; marks payments `is_test = true`; such orders are excluded from analytics by default and visibly flagged in admin. Production start fails with the sandbox unless `PAYMENTS_ALLOW_SANDBOX=true` (staging).
- Payment method `cash_on_delivery` exists as a non-online method, disabled by default (Q-21).
- Refunds: via adapter `refund()` when supported; otherwise a manual refund record (who, when, amount, reason), never auto-marked as refunded at the provider.

## Consequences
- + Checkout, order, and admin flows are fully testable now, with realistic async payment semantics (pending → paid/failed, duplicates, out-of-order).
- + Adding the real provider is one isolated adapter task plus contract tests reused from the sandbox suite.
- − Provider-specific features (installments, saved cards, Apple Pay) may need interface extensions later.
- Follow-up: when Q-03 is answered, a task "Payment adapter <provider>" (backend-engineer, verified by security-engineer); sandbox host/allowlist changes for the provider API at that time.

## Revisit when
The owner chooses a provider that requires an embedded (non-redirect) flow or tokenised recurring payments.
