# ADR-018 — Staff account lifecycle: bootstrap and recovery CLIs, TOTP-gated reset, step-up, password length

- Status: Proposed · Date: 2026-12-08 · Task: MG-025 · Deciders: software-architect (Team Lead to accept). Closes threat-model AR-6, AR-7, AR-12 and G-3 (staff part), G-6, G-9, G-16 (SEC-23, 40, 41, 42, 45). Amends ADR-005. **Security-relevant: security-engineer verification in M1.**

## Context
ADR-005 requires mandatory staff TOTP and RBAC, but it does not say how the first Owner is created, how staff recover a lost password or authenticator, or which actions need a fresh second factor. Without a defined path, teams ship seeded admin passwords (T3.12). Our shop has one Owner and at most 15 staff on one VPS. Whoever has shell access to the host already controls everything.

## Options
1. **Host CLIs for bootstrap and break-glass recovery. Email reset that also needs TOTP. Short step-up window for a fixed list of actions.**
2. Seed a default admin with a forced password change. Rejected: a known credential exists on the internet-facing host until the first login (T3.12), and restore drills need it.
3. Email-only staff reset. Rejected: mailbox compromise alone would give admin access.

## Decision
- **No seeded staff credentials anywhere.**
  - The demo seed creates staff only with `password_hash = NULL`, `status='invited'` and no token, so they cannot log in.
  - Tests create staff through module functions in `APP_ENV=test` only.
  - Restore drills never log in as staff (see G-16 below).
- **Bootstrap:** `npm run staff:bootstrap -- --email <e> [--name <n>]`.
  - Refuses unless no `active` Owner exists.
  - Creates an `invited` Owner and a `staff_invite` token (TTL 72 h) and prints the invite link `ADMIN_ORIGIN/admin/<invite page>#t=<token>` to the terminal only (never to logs). The invite page path is set by the designer, e.g. `/admin/davet`; the token is in the fragment per ADR-019.
  - Running it again before acceptance invalidates the earlier unused invite.
  - Acceptance sets the password and enrols TOTP in the same flow (SEC-41c).
  - Runs inside the `migrate` image (ADR-020) with the **`mg_app`** connection string, e.g. `docker compose run --rm -e DATABASE_URL=<mg_app url> -e ADMIN_ORIGIN=<admin origin> migrate node --conditions react-server --import tsx scripts/staff/bootstrap.ts --email …`. Locally it runs with `npm run`.
- **Break-glass recovery:** `docker compose run --rm -e DATABASE_URL=<mg_app url> -e ADMIN_ORIGIN=<admin origin> migrate node --conditions react-server --import tsx scripts/staff/recover.ts --email <e>`. Host shell only; same image and role.
  - For one staff user: clears `totp_secret_enc`/`totp_key_id`/`totp_enabled_at`, deletes recovery codes and revokes all sessions.
  - Issues a `password_reset` token (TTL 1 h) printed to the terminal.
  - Audited with actor `system` and `metadata.via = 'cli'`.
  - Covers the single-Owner "lost phone and/or password" case without hand-written SQL.
- **Staff password reset (web):**
  - `POST /api/v1/admin/auth/password-reset` → always 202.
  - `POST /api/v1/admin/auth/password-reset/confirm` with `{ token, newPassword, totpCode | recoveryCode }`. When the account has TOTP enrolled, a valid code is required (SEC-41d). An account without TOTP (only right after a CLI recovery) completes without a code, and the next login forces enrolment.
  - Completion revokes all sessions, clears the email lock, sends a notification, and does not sign in.
  - `auth_tokens` therefore allows `staff_user_id` for `password_reset` (G-3).
- **Lost 2FA by a non-Owner:** another staff user with `staff.manage` + step-up runs `POST /admin/staff/{id}/reset-2fa` after an out-of-band identity check (runbook). This clears TOTP and recovery codes, revokes sessions and is audited. The next password login forces enrolment (partial session limited to enrolment endpoints).
- **Recovery codes (G-6):** 10 codes of 120 bits each (24 base32 characters, shown in 6 groups of 4), stored as SHA-256. This meets the ≥ 112-bit rule, keeps redemption a single indexed `UPDATE`, and avoids 10 argon2 verifications per attempt. No schema change.
- **Step-up (AR-7):**
  - `defineRoute({ permission, stepUp: true })` requires `staff_sessions.two_factor_verified_at ≥ now − 10 min`, otherwise 401 `two-factor-required`.
  - `POST /api/v1/admin/auth/step-up` with `{ totpCode | recoveryCode }` refreshes `two_factor_verified_at`. It does not rotate the session token; rotation happens at login and at the partial→full transition (ADR-005 "rotate on TOTP step-up" means only that transition).
  - Step-up list: role create/edit/assign, staff invite/disable/unlock/reset-2FA, refunds, payment `failed_verification` resolution (ADR-017), customer export, **every** `settings.write`. Settings writes are rare, and one rule is simpler than per-key classification.
  - Not on the list: analytics export (aggregates only, no PII, SEC-81; permission + audit is enough).
- **Password length (AR-12):** staff 12–128 code points, customers 10–128 (SEC-23). Everything else in the policy is shared.
- **Owner role and last-Owner guard (G-9, accept-modified):**
  - The Owner role's effective permissions are **the full code catalog, computed in code**. The role has no `staff_role_permissions` rows, and a trigger rejects INSERT/UPDATE/DELETE of rows for the `is_owner` role. Adding a permission therefore needs no Owner migration, and nobody can edit Owner permissions.
  - The Owner role row cannot be updated (trigger) or deleted (existing system-role guard).
  - The DB last-Owner trigger keeps the condition "≥ 1 `active` Owner". The **2FA condition is an app rule** in the `staff` module (integration-tested): disabling, demoting or 2FA-resetting an Owner is refused when no *other* active Owner with `totp_enabled_at` would remain. It is not a DB rule because bootstrap and CLI recovery legitimately create a window in which the only Owner has no TOTP. An Owner without TOTP still has no admin access (no `two_factor_verified_at`).
- **Login lock keyed by email (G-2):** see ADR-019; it applies to staff too. `POST /admin/staff/{id}/unlock` (`staff.manage` + step-up, audited) deletes the lock bucket.
- **Restore drill (G-16, accept-modified):** the smoke step uses no staff credentials. It checks the `staff_users` count against the dump counts, sends `POST /api/v1/admin/auth/login` with a wrong password and expects the generic 401 (proves the auth path end to end), and runs customer-free storefront checks. No invite is issued on restored data.

## Consequences
- + No default credentials exist anywhere, and a documented recovery path exists for a one-Owner business.
- + Step-up is a single route option.
- − The CLI path depends on host shell access. This is acceptable because shell access already means full control. Its use is audited.
- − Recovery-code entry is long (24 characters). Rare use makes this acceptable.
- Follow-ups: backend (CLIs, reset confirm with TOTP, step-up endpoint and option, Owner permission resolution, staff-module rules); DBA (G-3, G-9 triggers, G-16 drill wording); devops (runbook commands, restore-drill step 6); designer (step-up dialog, staff reset pages).

## Revisit when
Passkeys/WebAuthn are adopted for staff (then step-up and recovery switch to WebAuthn), or there are more than ~15 staff, or SSO is needed.
