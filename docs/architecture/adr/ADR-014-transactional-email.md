# ADR-014 — `Mailer` interface: file adapter in dev/test, SMTP in production

- Status: Accepted (see DECISIONS.md) · Amended by ADR-019 (MG-025, proposed), ADR-022 (MG-032, proposed: emails per locale) · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept)

## Context
Account verification, password reset, staff invites, and order/payment/delivery notifications need email. The sending service and domain are not chosen (Q-18); no paid service without approval; agents cannot reach external SMTP from the sandbox.

## Options
1. **`Mailer` interface; adapters `file` (writes `.eml` + JSON to `.data/mail/`) and `smtp` (nodemailer) selected by config.** Works with any SMTP relay (existing mailbox, provider free tier) without code changes.
2. Provider HTTP API SDK (Postmark, SES, Resend). Better deliverability tooling; vendor choice and account required now.
3. Mailpit only. Dev convenience, not a production path.

## Decision
- Option 1 with **nodemailer 10.6.4** for `smtp` (TLS required, credentials via env). Mailpit is an optional dev compose service for visual checks by the owner.
- Emails are sent only from jobs (`email.send`), enqueued in the business transaction; templates are server-rendered React/TSX or string templates with escaped variables, Azerbaijani copy, plain-text alternative.
- No PII in logs (log template id, message id, recipient hash).
- Production startup fails if `MAIL_TRANSPORT=file` and `APP_ENV=production`.

## Consequences
- + Fully testable in the sandbox (assert on files); vendor-neutral.
- − Deliverability (SPF/DKIM/DMARC) depends on the owner's domain setup (Q-18/Q-19); documented in the go-live checklist.

## Revisit when
Volume or deliverability needs a dedicated provider API (bounce handling, analytics).
