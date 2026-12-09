# Runbook: staff accounts (first Owner, invites, password reset, break-glass recovery, lockout)

Audience: the project owner or whoever has shell access to the host. Design: ADR-018, ADR-019, SEC-38..42, SEC-49. Whoever has shell access to the host already controls everything, so these commands are the intended recovery path; every use is audited with actor `system` and `metadata.via = 'cli'`.

Both commands:

- read only `DATABASE_URL`, `APP_ENV` and `ADMIN_ORIGIN` (not the application's full secret set); values are never printed;
- must connect with the runtime role `mg_app` (never `mg_owner`); on the compose stack run them in the `migrate` image (it has no npm) with the `mg_app` connection string, for example `docker compose run --rm -e DATABASE_URL=<mg_app url> -e ADMIN_ORIGIN=<admin origin> migrate node --conditions react-server --import tsx scripts/staff/bootstrap.ts --email <email>` (and `scripts/staff/recover.ts` likewise); locally use `npm run staff:*` as shown below;
- print results to the terminal only. Never copy a link or token into a ticket, chat or log.

## 1. First Owner: `staff:bootstrap`

```bash
npm run staff:bootstrap -- --email owner@your-domain [--name "Full Name"]
```

1. It refuses unless **no active Owner exists**, and refuses if a pending Owner invite exists for a different address.
2. It creates an `invited` Owner (no password, no credentials anywhere) and prints one invite link on stdout, valid 72 hours:
   `https://<ADMIN_ORIGIN host>/admin/davet#t=<token>`. The token is in the URL fragment, so it never reaches server logs.
3. Open the link once. The invite page posts `{ token, newPassword }` to `POST /api/v1/admin/auth/invite/accept` (password 12-128 characters, no composition rules; it must not contain the product name, the email local part or a name word, and it must not appear in the bundled offline common-password list that ships with the application, so nothing is sent to a third party). The token works once; the account becomes `active`. It does **not** sign in.
4. Sign in with the password. The first login forces two-factor enrolment: scan the secret in an authenticator app, enter the first code, and **store the ten recovery codes now** (they are shown once and stored only as hashes).
5. Running the command again for the same address before step 3 invalidates the earlier link and prints a new one.

An Owner without enrolled TOTP has no admin access.

## 2. Break-glass: `staff:recover`

For a lost authenticator and recovery codes, or a locked-out single Owner:

```bash
npm run staff:recover -- --email owner@your-domain --confirm owner@your-domain
```

Without `--confirm` it asks you to retype the address (terminal only) and otherwise refuses. For that one staff user it:

- clears the TOTP secret, key id, enrolment time and last-used step;
- deletes all recovery codes;
- revokes every session;
- removes the email lock (failed-attempt counter and 15-minute lock);
- writes one audit row (`auth.staff.recover`, actor `system`, `via: cli`).

It does **not** change the password and prints no secret. The next sign-in goes through the forced enrolment again.

**Lost password and lost 2FA (including the sole Owner):** add `--issue-reset-link` (active accounts only):

```
npm run staff:recover -- --email <email> --issue-reset-link
```

After the usual confirmation it does everything above and also prints a one-time reset link to the terminal (stdout only, never logged, never mailed): `https://<admin host>/admin/sifre-berpasi#t=OP-...`. Hand it to the account holder over a trusted channel; it is valid **1 hour**, works **once**, replaces any earlier unused reset link, and is the only reset link that needs no second factor (the operator who runs the command already holds database access). The reset page then sets a new password, revokes every session and audits `auth.staff.password_reset.completed` with `via: cli`; the next sign-in forces two-factor enrolment. Self-service reset (section 3) never works for an account without enrolled TOTP, so a mailbox alone cannot take over an account.

## 3. Day-to-day account management (admin API)

All routes are on `ADMIN_ORIGIN` under `/api/v1/admin` and need an authenticated staff session with the permission shown. Routes marked **step-up** need a TOTP or recovery-code check within the last 10 minutes (`POST /admin/auth/step-up`), otherwise 401 `two-factor-required`. Every change is written to `audit_log` in the same transaction.

**Invite a staff member** (`POST /admin/staff/invitations`, `staff.manage`, step-up, `Idempotency-Key` header required, replay window 24 h)

1. Body `{ email, fullName, roleId }`. The account is created as `invited` with no password.
2. A one-time link valid **72 hours** is mailed to that address: `https://<admin host>/admin/davet#t=<token>`. The token is bound to that account (and so to its email), stored only as a hash, and works once.
3. The invite page posts `{ token, newPassword }` to `POST /admin/auth/invite/accept` (same password rules as section 1). The first sign-in then forces TOTP enrolment.
4. If mail delivery fails the account still exists and the response says `delivery: "failed"`: use `POST /admin/staff/{id}/invitation/resend` (replaces the earlier link, step-up). `POST /admin/staff/{id}/invitation/revoke` deletes a pending account and its link.
5. Guards: you can only assign a role whose permissions are a subset of your own; only an Owner can grant, change or manage the Owner role; nobody changes their own role.

**Other actions** (`staff.manage`, step-up unless noted): `POST /admin/staff/{id}/disable` (revokes every session immediately; refused for yourself and for the last active Owner), `.../enable`, `.../unlock` (clears a lockout early), `.../reset-2fa` (clears TOTP and recovery codes, revokes sessions, forces re-enrolment; never on yourself), `.../sessions/revoke` (no step-up), `PATCH /admin/staff/{id}` (role assignment, needs `If-Match`). You can only manage accounts whose role permissions are within your own.

**Roles** (`/admin/roles`, read `staff.read`, write `staff.manage` + step-up + `If-Match` on PATCH/DELETE): custom roles are created, edited and deleted freely (a role in use cannot be deleted); the Owner role cannot be changed and system roles cannot be renamed or deleted.

**Audit log** (`GET /admin/audit-log`, `audit.read`): newest first, cursor pagination, filters `actorId`, `action`, `entityType`, `entityId`, `from`, `to`. Secret-looking fields are redacted on output as well as on write.

**Staff password reset** (self-service, no session needed)

1. `POST /admin/auth/password-reset` with `{ email }` always answers 202 (the same for unknown, `invited` and `disabled` addresses). Limits: 5 per hour per IP and per email.
2. An `active` account **with TOTP enrolled** gets a mail with a link valid **1 hour**, single use: `https://<admin host>/admin/sifre-berpasi#t=<token>`. A newer request invalidates the earlier link.
3. The reset page posts `{ token, newPassword, totpCode | recoveryCode }` to `POST /admin/auth/password-reset/confirm`. The code is always required: an account **without enrolled TOTP gets no link at all** (the request still answers 202) and a token for it is refused with 422. A wrong code counts toward the 5-failure email lock. On success the password is replaced, **every session is revoked**, the lock is cleared, a notification mail is sent and the event is audited. Nobody is signed in automatically.
4. A used recovery code is consumed and audited like at sign-in.

**Mail in development.** With `MAIL_TRANSPORT=file` each message is written to `<parent of MEDIA_ROOT>/outbox/*.eml` (directory mode 0700, files 0600, random names). Open the file to get the link; delete it afterwards. Nothing is logged. `file` is refused in production, and the `smtp` transport is a placeholder until the mail job lands (M11): until then production cannot send invite or reset mail, so use `staff:bootstrap` / `staff:recover` (with `--issue-reset-link` for a lost password) for emergencies.

## 4. Behaviour to know

- **Lockout.** 5 failed password or second-factor attempts for one normalised email in 15 minutes lock that email for 15 minutes, whether or not the account exists (the response is identical). Locks and counters live in `rate_limits` (UNLOGGED: a database crash clears them). Unlocking early: `POST /admin/staff/{id}/unlock` (`staff.manage` plus step-up) or `staff:recover` (clears it for that user).
- **Per-IP limit.** 5 requests per minute per client IP across login, TOTP, enrolment, recovery and step-up (429 with `Retry-After`). The client IP is trusted only through `TRUSTED_PROXY_CIDRS`.
- **Sessions.** Cookie `__Host-mg_staff` (HttpOnly, Secure, SameSite=Strict). Password step gives a 5-minute partial session; after the second factor: idle 30 minutes, absolute 12 hours, at most 3 at once (a fourth signs out the oldest). Step-up routes need a TOTP check within 10 minutes.
- **Keys.** `TOTP_ENC_KEY` (64 hex characters) encrypts TOTP secrets (AES-256-GCM, bound to the account and `TOTP_KEY_ID`). If it is lost every staff user must be reset with `staff:recover`. Back it up separately from the database.
- **Audit.** Every login success and failure, lock, enrolment, recovery-code use, logout, bootstrap, recovery, invitation, role change, disable/enable, 2FA reset and password reset is written to `audit_log` in the same transaction as the change. Rows hold a keyed reference to the email (`metadata.emailRef`), never the email, a password, a hash, a code or a token.
