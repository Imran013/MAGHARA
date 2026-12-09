---
name: secure-session-auth
description: Implementation recipes for MAĞARA's own DB-backed session auth (ADR-005, ADR-016..019) - session token generation and hashing, __Host- cookies per origin, rotation and revocation, argon2id parameters, TOTP with encrypted secrets and recovery codes, step-up, email-keyed lockout, enumeration-safe flows, CSRF, and ASVS 5.0 mapping. Use when implementing or reviewing login, registration, password reset, 2FA, sessions, or staff auth.
---

# Secure session auth (MAĞARA)

Version scope: `@node-rs/argon2` 2.2.2, `@oslojs/otp` 1.1.0, `@oslojs/crypto`/`@oslojs/encoding` (ADR-005). Sources: The Copenhagen Book https://thecopenhagenbook.com (sessions, passwords, MFA), OWASP Cheat Sheets (Session Management, Password Storage, Authentication, Forgot Password), ASVS 5.0 chapters on authentication and session management. Complements `owasp-security`; this skill is the how-to. Realm separation: customer and staff have different cookies, tables or realm column, and permission sets.

Accepted decisions override any generic advice below: ADR-005 (base), ADR-016 (admin origin), ADR-017 (late-payment review, step-up use), ADR-018 (staff lifecycle), ADR-019 (token and config refinements). When this file and an ADR differ, the ADR wins; report the drift.

## Session tokens
- Token: 32 random bytes from a CSPRNG, base32 encoded (ADR-005). Store only `sha256(token)` hex as the session id; the raw token lives only in the cookie. DB leak must not yield usable sessions.
- There is no `SESSION_SECRET`. Session, cart, order-access and email tokens are random values stored as SHA-256; nothing is signed (ADR-019).
- Session row: `id_hash`, `user_id`, `created_at`, `last_seen_at`, idle/absolute expiry, `ip_hash?`, `user_agent` (trimmed), and for staff `two_factor_verified_at`.
- Customer: sliding 30 d idle (renewed when < 15 d left) with `absolute_expires_at` = creation + 90 d, which renewal never passes (ADR-019). Staff: idle 30 min, absolute 12 h (ADR-005). Values come from config, not handlers.
- Validate on each request: hash lookup, check expiry/idle, extend `last_seen_at` at most every N minutes (avoid a write per request).
- Rotate (new token, delete old) on login, role change, password change, and the partial-to-full 2FA transition. The step-up endpoint refreshes `two_factor_verified_at` and does not rotate (ADR-018). Revoke all other sessions on password change/reset. Logout deletes the row server-side.

## Cookies and origins
- `__Host-` prefix: `Secure; HttpOnly; Path=/` and no `Domain`. Names: `__Host-mg_session` (customer, Lax), `__Host-mg_staff` (staff, Strict), `__Host-mg_oa` (order access, Lax). Max-Age matches the DB expiry; clear with an expired cookie using identical attributes. Names never change per environment.
- Admin runs on its own origin `ADMIN_ORIGIN`, the storefront on `APP_ORIGIN` (ADR-016). `__Host-` makes cookies host-only: the staff cookie is set only by admin-host responses; customer, cart and order-access cookies only by storefront-host responses. Staff links use `absoluteUrl('staff', path)`, customer links and provider callbacks use `absoluteUrl('customer', path)`; never build URLs from the `Host` header.
- Order access without an account: 32-byte token, SHA-256 in `order_access_tokens`, bound to one order, sent only as `__Host-mg_oa` (origin `checkout` TTL 7 d full detail; `lookup` TTL 1 h masked view). Never in a URL or response body (ADR-019).
- Set via the route handler response, never from client JS. Dev over `localhost`/`admin.localhost` relies on browsers accepting `Secure` there; the ADR-016 M1 spike confirms it, with fallback to the local Caddy HTTPS stack, not a dev-only prefix switch.

## CSRF
- Cookies are the ambient credential, so every state-changing request (POST/PUT/PATCH/DELETE) verifies, before any work:
  - `Origin` equals the expected origin for the route group: `/api/v1/admin/**` must carry `ADMIN_ORIGIN`; every other mutating `/api/v1/**` route `APP_ORIGIN` (ADR-016).
  - `Sec-Fetch-Site`, when present, is `same-origin` (a storefront-to-admin request is `same-site` and rejected).
  - JSON `Content-Type`.
- One shared guard used by `defineRoute`, not per handler. No CORS. Never mutate on GET.

## Passwords (argon2id)
- `@node-rs/argon2` `hash(password, { algorithm: Argon2id, memoryCost: 19456 (19 MiB), timeCost: 2, parallelism: 1 })` as the OWASP minimum; tune upward on the production host so one hash takes ~100-250 ms, record chosen parameters in config. Verify with `verify`; rehash on login when parameters are stale.
- Length in code points: customers 10-128, staff 12-128 (ADR-018). No composition rules, allow all Unicode, normalise NFKC before hashing. Check against a breached-password list if one is bundled/offline; do not send passwords to third parties.
- Lockout is keyed by email, not account: failed-login counting and the 15-min lock use `sha256(normalised email)` in `rate_limits` (`login-fail:<realm>:<h>` per 15-min window, `login-lock:<realm>:<h>` with `window_start` = lock start) for every submitted email, existing or not, in both realms. No `failed_login_count`/`locked_until` columns. Staff unlock deletes the lock key (`staff.manage` + step-up, audited). Security buckets live in PostgreSQL and fail closed; public GET buckets use the in-memory store and fail open (ADR-019). Reject over-limit before running the hash.

## Enumeration safety
- Login, register, reset: identical response body, status, and approximate timing whether or not the account exists. Verify against a dummy hash when the user is missing; the email-keyed lockout above gives unknown emails the same behaviour. Registration of an existing email sends an "already registered" email instead of an error. Reset always replies "if the account exists, an email was sent" (staff reset: always 202).

## Password reset and email-link tokens
- Random 32-byte token, store only its hash, single use, bound to user and purpose; a token of one purpose is rejected for every other. TTLs: staff invite 72 h, staff recovery/reset 1 h, others as set in config (<= 60 min for customer reset). Delete on use; invalidate on password change.
- Email-link tokens (verify-email, reset in both realms, staff invite, email change) travel in the URL fragment (`...#t=<token>`). The page reads it with client JS and POSTs it; GET never consumes a token, so mail-scanner prefetch cannot burn it. Token pages send `Referrer-Policy: no-referrer`, `Cache-Control: no-store` and noindex (ADR-019).
- Email change: new address verified before it takes effect, old address notified, current password required to start (ADR-019).
- Staff web reset confirm takes `{ token, newPassword, totpCode | recoveryCode }`; a code is required when TOTP is enrolled. Completion revokes all sessions, clears the email lock, notifies, and does not sign in (ADR-018).
- No seeded staff credentials anywhere. First Owner via `staff:bootstrap` (invite link printed to the terminal only), break-glass via `staff:recover`, both host CLIs using `mg_app`, audited with actor `system` (ADR-018).

## TOTP and recovery codes (staff mandatory)
- `@oslojs/otp`: 20-byte secret, SHA-1/6 digits/30 s (authenticator-app compatible), accept +-1 step; store last accepted counter to block replay. Rate-limit attempts per account in the TOTP/step-up bucket.
- Encrypt the TOTP secret at rest: AES-256-GCM via `@oslojs/crypto`, key from env `TOTP_ENC_KEY` (64 hex characters = exactly 32 bytes), random 12-byte nonce per secret, `staff_users.totp_key_id smallint` (current = 1, NULL iff no secret), AAD = `staffUserId || keyId` (ADR-019). A second key for rotation is designed with the M11 rotation runbook. Key never logged or committed.
- Enrolment: show secret/QR once, require a valid code to activate. Recovery: 10 single-use codes of 120 bits each (24 base32 characters, shown as 6 groups of 4), stored as SHA-256 (not argon2: keeps redemption one indexed UPDATE), show once, regenerate invalidates the old set. Disabling or resetting 2FA is an audited, permission-gated staff action; a non-Owner's lost 2FA is reset by another staff user with `staff.manage` + step-up.
- Staff routes require full 2FA. Sensitive actions use `defineRoute({ permission, stepUp: true })`: `two_factor_verified_at` within 10 min, else 401 `two-factor-required`. `POST /api/v1/admin/auth/step-up` with `{ totpCode | recoveryCode }` refreshes it. Step-up list: role create/edit/assign, staff invite/disable/unlock/reset-2FA, refunds, payment `failed_verification` resolution (ADR-017), customer export, every `settings.write` (ADR-018).
- Owner role permissions are the full code catalog computed in code, with no `staff_role_permissions` rows (ADR-018). An Owner without TOTP has no admin access.

## Authorization and audit
- Check authentication, then permission (code-defined permissions -> DB roles), then object ownership for customers, in the module (not only the route). Default deny.
- Audit every login success/failure, 2FA events, password/reset, role changes, session revocation, in the same transaction as the change; no secrets or raw tokens in audit rows or logs (pino redaction paths). Pseudonymise emails/phones in logs with `LOG_HMAC_KEY` (HMAC-SHA256), not a plain hash.

## ASVS 5.0 mapping (use as review checklist)
- Authentication/password (V6): length, hashing, breached check, rate limiting, enumeration, reset flows.
- Session management (V7): token entropy, hashed storage, rotation, idle/absolute timeout, logout, cookie flags.
- Verify exact requirement numbers against the ASVS 5.0 document when citing in reviews.

## Pitfalls
- Comparing tokens/hashes with `===`: use `timingSafeEqual` on equal-length buffers (hash both first).
- Logging request headers (cookie) or bodies on auth routes.
- Extending sessions on every request via a write; deadlock/hot-row load.
- Remember-me implemented as a second long-lived cookie with a weaker check.
- Staff and customer sharing one user table without a realm check on every query.
- Consuming an email token on GET, or putting it in the query string (logs, Referer, scanners).
- Using the old env names `TOTP_ENCRYPTION_KEY` or `SESSION_SECRET`.
