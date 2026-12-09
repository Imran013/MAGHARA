# ADR-005 — Own DB-session authentication, two realms, staff TOTP, permission-based RBAC

- Status: Accepted (see DECISIONS.md) · Amended by ADR-016, ADR-018, ADR-019 (MG-025, proposed) · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept). **Security-relevant: security-engineer threat model and review required before implementation (M1).**

## Context
Customers need email/password accounts; staff need strong authentication, granular permissions, and an audit trail. Requirements: secure-by-default, revocable sessions, no third-party identity service (no paid services), compatibility with Next.js 16 route handlers and Server Components, and full control over error responses (RFC 9457) and audit logging.

## Options
1. **Own session module** following OWASP ASVS 5.0 V6/V7 and the Copenhagen Book patterns: opaque tokens, DB sessions, argon2id, small audited primitives (`@node-rs/argon2`, `@oslojs/*`). Full control, small surface; requires careful review.
2. Better Auth 1.7. Feature-rich (2FA, admin plugin, Drizzle adapter), active. But it owns its own endpoints (`/api/auth/*`), error shapes and schema conventions, a large dependency surface with its own CVE history, and single-realm assumptions; customer/staff separation and our audit/RBAC model would be bolted on.
3. Auth.js (NextAuth v5). Long-running beta, JWT-first defaults, credentials provider discouraged by its maintainers.
4. External IdP (Keycloak self-hosted, Auth0/Clerk). Extra service to run or a paid vendor.

## Decision
Option 1:
- **Realms:** `customer` and `staff`, separate account tables, separate session tables or a realm column with a check, separate cookies: `__Host-mg_session` (Lax, sliding 30 d, renewed when < 15 d left) and `__Host-mg_staff` (Strict, idle 30 min, absolute 12 h). All cookies `HttpOnly; Secure; Path=/`.
- **Tokens:** 32 bytes CSPRNG, base32 lowercase; DB stores SHA-256 hash only; constant-time compare not needed (lookup by hash). Rotate on login, TOTP step-up, role change; revoke on logout, password change/reset, staff disable.
- **Passwords:** argon2id via `@node-rs/argon2` 2.2.2 (memory ≥ 19 MiB, t=2, p=1; parameters in config; rehash on login if outdated); length 10–128; reject top common passwords (bundled list).
- **Staff 2FA:** TOTP (RFC 6238) with `@oslojs/otp` 1.1.0; secret encrypted at rest (AES-256-GCM, key `TOTP_ENC_KEY` from env); 10 one-time recovery codes (hashed); mandatory before first admin access.
- **Tokens for email flows** (verify, reset, invite): 32 bytes, hashed at rest, single use, TTL 24 h / 1 h / 72 h.
- **CSRF:** SameSite cookies + required `Origin == APP_ORIGIN` on every non-GET `/api/v1` request + JSON content type.
- **Rate limits:** login, registration, reset, TOTP, guest order lookup, coupon validation (values in `api-contracts.md` §3), stored in PostgreSQL.
- **RBAC:** permissions are code constants (`catalog.write`, `orders.update`, …; catalog in `api-contracts.md` §4). Roles are DB rows holding permission sets, editable by `staff.manage`. Seeded roles per Q-10. Each route declares its permission; a test enumerates routes and fails on missing declarations. Last Owner cannot be removed/disabled.
- **Audit:** all staff mutations and security events (login success/failure, 2FA changes, role changes, exports) to append-only `audit_log`.

## Consequences
- + Minimal dependencies; behaviour exactly matching our API conventions and audit needs.
- − Security-critical code is ours: mandatory threat model, ASVS checklist tests, `security-engineer` verification of M1, and property/abuse tests (enumeration, fixation, brute force).
- Follow-up: security-engineer threat model; DBA designs identity tables; skill for secure session implementation (see `skill-gaps.md`).

## Revisit when
Social login, SSO for staff, or passkeys become requirements (then re-evaluate Better Auth or WebAuthn via `@oslojs/webauthn`).
