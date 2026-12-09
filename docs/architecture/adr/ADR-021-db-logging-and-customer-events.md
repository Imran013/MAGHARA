# ADR-021 — Database log store and consented customer-event store

- Status: Accepted (2026-12-09; owner decisions 2026-12-08, see the end of this ADR) · Date: 2026-12-08 · Task: MG-027 · Deciders: software-architect, Team Lead, owner. Amends ADR-012 (Logs), ADR-008 (new purge jobs) and ADR-019 AR-11 (the memory rate-limit store also covers `POST /api/v1/events`; EX-05). Replaces exception EX-09 as worded. **Security-relevant (personal data, DB privileges, new public endpoint): security-engineer verification.** Not legal advice.

## Context
Owner decisions (MG-027): (1) customer 2FA comes later, not at launch, so EX-08 stays as an accepted temporary exception and customer TOTP goes to the backlog; (2) logs must be stored in the database, not only on the server (EX-09 as proposed is rejected); (3) the owner plans to build sales models from customer data later. Constraints: one PostgreSQL 18, no new paid service (ADR-001/012), SEC-52 redaction must not be weakened, and logging must never block or fail a request.

## Options
- Log storage: **same PostgreSQL, separate schema** vs a self-hosted log stack (Loki/OpenSearch: new service and ops work) vs a hosted log service (paid; needs owner approval).
- Store layout: **two stores (operational logs; customer events)** vs one table for both (mixes purposes, retention and access, so analytics readers would see security logs).
- DB sink: **in-process buffered pino destination** vs a pino worker-thread transport (bundling and file-resolution issues in Next standalone output) vs a log shipper reading Docker logs (another service).
- Analytics access: **new `mg_analytics` role scoped to schema `analytics`** vs `mg_readonly` (the backup role reads every table, including names, emails and addresses).

## Decision

### 1. Store A: operational log (`ops.app_log`)
- **Path:** pino keeps writing JSON to stdout exactly as in ADR-012 (Docker rotation stays). A second destination is added with `pino.multistream`. It receives the **same serialised line after pino redaction**, so SEC-52 holds by construction. The sink then maps allow-listed fields to columns and drops everything else.
- **Level:** `info`+ (`LOG_DB_LEVEL`, default `info`; `off` disables). Debug never reaches the DB. Health-check requests are not written.
- **Non-blocking:** `write()` only parses and pushes into a bounded in-memory buffer (10 000 records). A timer flushes every 1 s, or at 500 records, with one multi-row parameterised INSERT. It uses a dedicated `pg` pool (max 2 connections, `statement_timeout` 2 s), separate from the request pool.
  - Buffer full → drop `info` first, then the oldest records. Count drops; at most one stdout `warn` per minute (`log_sink.dropped`).
  - DB error → retry with backoff up to 3 times, then drop the batch and report on stdout only. The sink never logs into itself and never throws into the caller.
  - `SIGTERM` → final flush with a 2 s deadline. Stdout remains the complete record; the DB copy is best-effort.
- **Fields:** `id` (bigint identity) · `ts` · `level` (smallint) · `category` (`app` | `security`) · `event` (dotted code, e.g. `auth.login.failed`, `webhook.signature_failed`, `payment.failed_verification`, `authz.denied`, `csrf.rejected`, `auth.lockout`, `audit.write_failed`) · `msg` (≤ 500 chars) · `request_id` · `method` · `route` (template, no query string) · `status` · `duration_ms` · `actor_type` (`customer` | `staff` | `system` | `anonymous`) · `actor_id` (internal UUID only) · `email_hmac` (SEC-52 truncated HMAC, when needed) · `ip_hmac` (truncated HMAC-SHA256 with `LOG_HMAC_KEY`, security events only) · `job_name`, `job_id` · `err_type`, `err_msg` (≤ 500) · `err_stack` (level ≥ error, ≤ 4 KB) · `release` (commit SHA) · `context` (jsonb, allow-listed keys, ≤ 2 KB).
- **Free-text fields** (`msg`, `err_msg`, `err_stack`): the error serializer keeps only `name`, `code`, `message` and `stack`, and drops driver fields that echo values (PostgreSQL `detail`, `where`, `parameters`, `query`; HTTP client `config`/`request`/`response`). Before storage, email- and phone-like patterns become `[email]`/`[phone]` and URL query strings are cut. Log messages are constant strings; data goes in allow-listed fields, never interpolated into `msg`.
- **Never stored:** raw email, phone, name, address, IP, user agent, card data, tokens, cookies, request/response bodies, query strings, gift messages. SEC-52 is **extended, not weakened**: add explicit redaction paths for `ip`, `remoteAddress`, `req.headers["x-forwarded-for"]`, `req.headers["x-real-ip"]`, `req.headers["user-agent"]`, `name`, `firstName`, `lastName`, `fullName`, `recipientName`, `cardNumber`, `pan`, `cvc`, `cvv` (pino paths are exact or `*.key`; prefix wildcards such as `*name` or `card*` do not work). The column and `context` allow-lists are the primary guard for the DB copy; redaction is the guard for stdout.
- **Privileges:** `mg_app` gets `INSERT` only. It has no `SELECT`, `UPDATE` or `DELETE`, so a compromised app cannot read or rewrite history. Admin log viewing, if ever needed, is a separate decision.
- **Retention and purge:** `info` 30 days (ADR-012 Q-15). `warn`+ and all `security` rows: 180 days.
  - Daily pg-boss job `ops.purge-logs` (03:30 `Asia/Baku`) calls `ops.purge_app_log()`. It is a `SECURITY DEFINER` function (rules in §4). Retention is hard-coded in the function (no cutoff parameter). It deletes in batches of 10 000, so the app can delete only expired rows.
  - Partitioning is deferred; the DBA adds monthly partitions if the table passes about 5 GB.
- **Alerting (SEC-53):** a pg-boss alert job (every 5 min) calls the definer function `ops.alert_counts(since)`, which returns counts per `event` code and per HTTP status class only (no rows; `since` is clamped to the last 24 h), so `mg_app` still cannot read logs. Host cron keeps the checks that must work while the DB or app is down: disk, backup failure, DB reachability, and the stdout fallback.
- **Separation (ASVS 16.4.3):** this is not a logically separate system (same host, same DB). Residual risk: DB-level tampering by `mg_owner`/superuser. Compensating controls: app role is insert-only, encrypted off-host backups, and stdout copy on the host. Recorded as the re-worded EX-09 (`docs/security/exceptions.md`).
- **Unchanged:** `audit_log` (business audit, same transaction, ADR-005/019) stays separate and is not replaced by this store. Its full IP (SEC-84, ≥ 1 year) is a separate, already-accepted decision; it is included in the legal review (owner decision 4).

### 2. Store B: customer-event store (`analytics.event`)
- **Purpose:** product analytics and future sales models (recommendations, demand, conversion). "Sales models" is read as improving MAĞARA's own sales. Sharing or selling data to third parties is **out of scope** and would need a new decision.
- **Basis:** collected **only with recorded `analytics` consent**. Without consent, nothing is written to store B, and there is no visitor cookie and no events. Order, payment and delivery data needed to fulfil orders stays in the order domain (existing tables, existing admin reports). It is not copied to store B.
- **Pseudonymous keys** (no contact data in the schema):
  - `visitor_id`: random UUID in first-party cookie `__Host-mg_vid` (SEC-33: `Secure`, `HttpOnly`, `Path=/`, `SameSite=Lax`, 12 months). Set only by the consent endpoint after the consent row is written; deleted on withdrawal.
  - `subject_id`: random UUID stored as `customer.analytics_subject_id` (public schema, not readable by `mg_analytics`). Created on a signed-in customer's first consent. Not the customer id. Every subject id ever issued is also kept in `public.analytics_subject` (`customer_id`, `subject_id`, `created_at`, `retired_at`; not readable by `mg_analytics`) so erasure still finds ids retired by withdrawal.
  - `visit_id`: random UUID per 30-min inactivity visit.
  - `visitor_id` is null for a signed-in customer whose consent is in force on a device without `__Host-mg_vid`; every event has at least one of `visitor_id`/`subject_id` (check constraint).
  - Linking: events carry both `visitor_id` and `subject_id` after sign-in. Past events are not rewritten.
  - Signed in, the customer's own consent governs: if it is not in force (never given, withdrawn on any device, or expired), no events are accepted from that session, even if the device's visitor consent is in force.
- **Events (v1):** `page_view`, `product_view`, `search`, `search_result_click`, `discovery_step`, `discovery_complete`, `box_item_added`, `cart_add`, `cart_remove`, `checkout_start`, `checkout_step`, `order_placed`, `payment_result`, `order_status_changed` (cancelled/refunded/delivered).
- **Common fields:** `id` (UUIDv7) · `occurred_at` · `received_at` · `type` · `schema_version` · `visitor_id` · `subject_id` (nullable) · `visit_id` · `consent_id` (FK → consent record in force) · `route` (template) · `page_type` · `device_class` (`mobile` | `tablet` | `desktop`, derived server-side; raw UA is not stored) · `locale` · `referrer_class` (`direct` | `internal` | `search` | `social` | `other`) · `utm_source`, `utm_medium`, `utm_campaign` (charset `[A-Za-z0-9._-]`, ≤ 64, else dropped; no `@`, so an email cannot be carried) · `is_test` · `props` (jsonb, strict Zod schema per type, ≤ 2 KB).
- **Props (examples):**
  - product, variant and category ids; `price_minor`; list position;
  - search: normalised query text (≤ 100 chars), with email- and phone-like patterns replaced by `[email]`/`[phone]`; results count; filter codes. The text is untrusted input wherever it is reused (models, RAG evaluation). Residual risk: a query can still contain a name or street that no pattern catches; this is stated in the privacy notice and covered by erasure;
  - `order_placed`: `order_id`, lines (product/variant id, qty, unit price), totals, coupon used (bool), delivery zone code. No address, name, phone, email, gift message or recipient data.
- **Write paths:**
  - **Behavioural events** (views, search, clicks, discovery, box, cart): `POST /api/v1/events` (`fetch` with `keepalive: true` and `Content-Type: application/json`; ≤ 20 events and ≤ 16 KB per batch; SEC-09 CSRF unchanged, so no `text/plain`/`sendBeacon` exception; rate-limited in the in-process memory store, fails open, see `api-contracts.md` §3 and EX-05). `visitor_id`/`subject_id` come from the `__Host-mg_vid` cookie and the session, never from the body. The server resolves `consent_id` from `consent_record` (latest `analytics` row for that visitor or customer, granted, current notice, < 12 months); the `__Host-mg_consent` cookie is never trusted for gating. No consent in force → `204`, nothing written. `occurred_at` is clamped to `received_at` − 10 min … `received_at`. Written via a buffered writer like the one in §1; dropped on overload.
  - **Authoritative events** (`order_placed`, `payment_result`, `order_status_changed`): `analytics.emit(ctx, …)` inserts one row **inside the business transaction** when the subject has consent. `order_placed` uses the checkout request's cookie and session. `payment_result` and `order_status_changed` (webhook, job or staff context) are emitted only for orders of a customer whose consent is in force at emit time; guest orders get `order_placed` only. The insert runs in a `SAVEPOINT`: if it fails, only the savepoint rolls back, a `warn` is logged, and the order still commits. Analytics never blocks checkout.
- **Retention and purge:** raw events 13 months (covers year-over-year gift seasons). Daily pg-boss job `analytics.purge-events` calls `analytics.purge_expired()` (definer function, rules in §4). Non-identifying aggregates (no visitor/subject ids) may be kept longer when they are built later.
- **Withdrawal and deletion:**
  - Withdrawal stops collection immediately (new consent row, `__Host-mg_vid` cleared, `analytics_subject_id` nulled, `analytics_subject.retired_at` set). A new id is issued if the customer consents again. The visitor withdrawal dialog offers "also delete my data"; erasure reads `__Host-mg_vid` before the cookie is cleared. After that, a visitor's events cannot be tied to the person and age out at 13 months.
  - "Delete my data" (account settings, or the banner for visitors) and account anonymisation (`POST /account/deletion`) call `analytics.erase_subject(subject_id)` / `analytics.erase_visitor(visitor_id)`. Ids come only from the session (all of the customer's rows in `analytics_subject`) or the cookie, never from the request body. These definer functions delete the subject's events and the events of every visitor_id linked to it.
  - Staff-initiated erasure (request received by email) needs `customers.write` and is audited.
  - Erased data persists in backups until they age out (≤ 12 weeks, ADR-012); this is documented in the privacy notice.
- **Privileges:**
  - `mg_app`: `INSERT`, plus `SELECT` for admin funnel reports (`analytics.read`, aggregates only per SEC-81); no `UPDATE`/`DELETE`; `EXECUTE` on purge/erase functions.
  - **New login role `mg_analytics`:** `USAGE` on schema `analytics` and `SELECT` on its tables only (also via `ALTER DEFAULT PRIVILEGES` for future tables). No access to `public`, `ops` or `pgboss`, and no `EXECUTE` on any definer function. `CONNECTION LIMIT 2`, `statement_timeout` 60 s and `idle_in_transaction_session_timeout` 60 s, because it reads the production primary. The DB port stays unpublished; access is via SSH tunnel or a one-shot compose run.
  - `mg_readonly` remains the backup/verification role only.

### 3. Consent record (`consent_record`, public schema, append-only)
- **Append-only by grants:** `mg_app` has `INSERT, SELECT` only (no `UPDATE`/`DELETE`/`TRUNCATE`). There is no SEC-51-style delete trigger, because the retention purge below deletes through the definer function; that function is the only delete path. (Superseded in detail by the clarification below: a dedicated guard trigger.)
- **Fields:** `id` (UUIDv7) · `customer_id` (nullable FK) · `visitor_id` (nullable; one of the two required) · `purpose` (`analytics` | `marketing_email`) · `granted` (bool) · `notice_version` (text, e.g. `privacy-2027-01`) · `source` (`banner` | `account_settings` | `checkout` | `admin_on_request`) · `recorded_at` · `request_id`. No IP and no user agent.
- **Semantics:** the current state is the latest row per (subject, purpose). Changes add rows; there are no updates. `customer.marketing_consent(+at)` stays as a cached current value, written in the same transaction. A new `notice_version` with material changes re-asks consent. Consent and the `__Host-mg_vid` cookie expire after 12 months, and the visitor is asked again.
- **Before a choice:** a minimal `__Host-mg_consent` cookie stores the choice and notice version (strictly necessary; no identifier). It only drives the banner UI and is never trusted for gating. No events are sent before or without "accept".
- **Retention:** rows are kept while in effect, then 3 years after being superseded or after the subject's data is erased (proof of consent). Purged by `analytics.purge_expired()` in the same daily job. Legal review to confirm.

#### Clarification 2026-12-09 (MG-042): purge mechanism for the append-only `consent_record`
§3 said "no delete trigger", while `schema.md` applies the generic `forbid_mutation` triggers and left the purge path open. Decision:
- **Guard trigger, not the generic one.** `consent_record` gets its own `BEFORE UPDATE OR DELETE … FOR EACH ROW` trigger `consent_record_guard()` plus the generic `forbid_truncate()`. `UPDATE` is always rejected (`55000`). `DELETE` is rejected unless **both** hold: `current_user` is the table owner (looked up from `pg_class.relowner`, so no hard-coded role name) **and** `current_setting('mg.purge_ctx', true) = 'consent_retention'`.
- **The only delete path is `analytics.purge_expired()`** (definer, owned by `mg_owner`, §4 hardening). It runs `set_config('mg.purge_ctx', 'consent_retention', true)` (transaction-local) right before its consent `DELETE` and clears it right after. The flag is not a security boundary: any session can set a custom setting. The boundary is grants (`mg_app` has no `DELETE`) plus the owner check. The flag only stops accidental owner-level deletes (migrations, `psql` as `mg_owner`) and lets PGlite tests, which run as superuser and table owner, prove that a plain `DELETE` is rejected.
- **No `ALTER TABLE … DISABLE TRIGGER` in the job** (it needs an `ACCESS EXCLUSIVE` lock on a table the app writes). That remains the `audit_log` pattern only (a reviewed migration). **No partition drop:** retention depends on supersession, not on `recorded_at` alone.
- **Expiry rule (hard-coded in the function, no parameters).** A row's end of effect is the earliest of:
  1. the `recorded_at` of the next row for the same subject (same `customer_id` if set, otherwise the same `visitor_id`) and `purpose`;
  2. `recorded_at + 12 months` for `purpose = 'analytics'` (consent expiry, §3);
  3. `customers.anonymised_at` of its customer.

  The function deletes rows whose end of effect is more than 3 years ago, in batches of 10 000, skipping rows still referenced by `analytics.event` (`NOT EXISTS`). It purges events before consent rows in the same call and returns deleted counts; the job logs them at `info` (counts only).
- **FK:** `consent_record.customer_id → customers` becomes `ON DELETE RESTRICT`. Customers are anonymised, never hard-deleted, and a `SET NULL` action would be an `UPDATE` that the guard rejects.
- Follow-ups:
  - DBA: update `schema.md` §19 (guard trigger instead of `forbid_mutation`, FK `RESTRICT`, expiry rule); the M-analytics migration with the function and trigger. Tests: plain `DELETE`/`UPDATE`/`TRUNCATE` rejected as owner on PGlite; `mg_app` `DELETE` → `42501` on PG; the purge deletes exactly the expired rows (superseded, 12-month analytics expiry, anonymised customer) and keeps the latest in-effect row and rows referenced by events; `verify-restore.sql` checks the trigger exists.
  - Devops: CI grant test asserts `mg_app` has no `DELETE`/`UPDATE`/`TRUNCATE` on `consent_record` and `EXECUTE` only on the five definer functions; the `analytics.purge-events` job alert on failure (existing job alerting).
  - Security: verify the guard and flag semantics.

### 4. Env, roles, jobs added
- Env: `LOG_DB_LEVEL`. Compose: `MG_ANALYTICS_PASSWORD`. Secrets reuse `LOG_HMAC_KEY` (SEC-02).
- Schemas `ops` and `analytics`, owned by `mg_owner` and migrated by `db:migrate`. Neither schema is in any role's default `search_path`; queries schema-qualify.
- **Definer functions** (`ops.purge_app_log`, `ops.alert_counts`, `analytics.purge_expired`, `analytics.erase_subject`, `analytics.erase_visitor`): `SECURITY DEFINER`, owned by `mg_owner`, `SET search_path = pg_catalog, pg_temp` (temp schema last) with every object schema-qualified in the body. `REVOKE ALL ON FUNCTION … FROM PUBLIC`, then `GRANT EXECUTE` to `mg_app` only; `ALTER DEFAULT PRIVILEGES IN SCHEMA ops, analytics REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`. A CI grant test asserts this.
- The sink's `INSERT` uses no `RETURNING` and no `ON CONFLICT` (both need `SELECT`).
- Jobs: `ops.purge-logs` (daily), `analytics.purge-events` (daily; also purges expired consent rows).

## Consequences
- \+ The owner gets queryable logs and a model-ready event history on existing infrastructure at no added cost. SEC-52 is unchanged and gains new paths. Analytics readers never see contact data.
- \+ Insert-only app access makes DB logs more tamper-resistant than host files against an app compromise.
- − More DB writes (estimate at launch: < 100k log rows/day ≈ 40 MB/day, 30–180-day window ≈ 1–3 GB). These are covered by backups and disk alerts (SEC-53 disk > 80 %).
- − The DB log copy can lose records under overload or DB outage; stdout stays authoritative for incidents.
- − New UI and content work: consent banner, privacy settings, "delete my data", and a privacy notice update.
- − Still no logically separate log system (ASVS 16.4.3); residual risk to be re-recorded.
- Follow-ups:
  - DBA: schemas `ops`/`analytics` (no role `search_path`); `ops.app_log`; `analytics.event` (nullable `visitor_id`/`subject_id` with the at-least-one check, `consent_id` FK); `public.consent_record` (append-only by grants, §3); `public.analytics_subject`; `customer.analytics_subject_id`; role `mg_analytics` with its limits and default privileges; the five definer functions with fixed retention and §4 hardening; CI grant test.
  - Backend: pino multistream DB sink with buffer, drop and flush rules; error serializer field drop; new SEC-52 redaction paths and `msg`/`err_*` pattern scrub; `analytics.emit` in a `SAVEPOINT`; server-side consent resolution from `consent_record`; `POST /events` (memory rate limit, UTM charset, `occurred_at` clamp, search-text scrub); consent, erasure and admin erasure endpoints; cookies `__Host-mg_vid`/`__Host-mg_consent`; jobs `ops.purge-logs`, `analytics.purge-events` and the 5-min alert job.
  - Frontend: event client with `fetch` `keepalive` (no `sendBeacon`); sends nothing until the consent endpoint has recorded "accept".
  - API contracts: done (`api-contracts.md` §2, §3, §5).
  - Security: SEC-33/52/53 and EX-05/08/09 updated.
  - UX/design: banner, privacy settings, "delete my data".
  - QA: log-capture tests for both stores; consent gating (no consent → 204, nothing written); grant tests.

## Owner decisions (2026-12-08)
1. Retention accepted: logs 30 d (`info`) / 180 d (`warn`+, `security`); raw events 13 months; consent proof 3 years.
2. Customer data is used only for MAĞARA's own models. No sharing with or sale to third parties; changing this needs a new decision and new consent.
3. The owner is the analytics user (`mg_analytics` access). Model work starts when the owner decides.
4. **Legal review** of consent wording, retention periods (including the full IP in `audit_log`, SEC-84) and the purpose under Azerbaijani personal-data law (and any data-localisation rule for the hosting location) is arranged by the owner. Findings may change retention or wording through a new ADR. This ADR is not legal advice.
5. Customer 2FA comes later (EX-08 accepted-temporary; backlog item).

## Revisit when
Log volume exceeds about 5 GB, a separate log system or hosted observability is approved, or model work needs features beyond the v1 event list.
