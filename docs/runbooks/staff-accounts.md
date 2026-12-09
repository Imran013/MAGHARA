# Runbook: staff accounts (first Owner, break-glass recovery, lockout)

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
3. Open the link once. The invite page posts `{ token, newPassword }` to `POST /api/v1/admin/auth/invite/accept` (password 12-128 characters; it must not contain the product name or the email local part). The token works once; the account becomes `active`. It does **not** sign in.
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

It does **not** change the password and prints no secret. The next sign-in goes through the forced enrolment again. If the password is also lost: the staff password-reset flow (S1.3) has not shipped yet. A sole active Owner who lost the password therefore has **no recovery path** until it ships, and `staff:bootstrap` refuses to run while an active Owner exists. With other active staff, use a member who holds `staff.manage`.

## 3. Behaviour to know

- **Lockout.** 5 failed password or second-factor attempts for one normalised email in 15 minutes lock that email for 15 minutes, whether or not the account exists (the response is identical). Locks and counters live in `rate_limits` (UNLOGGED: a database crash clears them). Unlocking early: `staff:recover` (clears it for that user), or a staff member with `staff.manage` plus step-up once the admin UI ships.
- **Per-IP limit.** 5 requests per minute per client IP across login, TOTP, enrolment, recovery and step-up (429 with `Retry-After`). The client IP is trusted only through `TRUSTED_PROXY_CIDRS`.
- **Sessions.** Cookie `__Host-mg_staff` (HttpOnly, Secure, SameSite=Strict). Password step gives a 5-minute partial session; after the second factor: idle 30 minutes, absolute 12 hours, at most 3 at once (a fourth signs out the oldest). Step-up routes need a TOTP check within 10 minutes.
- **Keys.** `TOTP_ENC_KEY` (64 hex characters) encrypts TOTP secrets (AES-256-GCM, bound to the account and `TOTP_KEY_ID`). If it is lost every staff user must be reset with `staff:recover`. Back it up separately from the database.
- **Audit.** Every login success and failure, lock, enrolment, recovery-code use, logout, bootstrap and recovery is written to `audit_log` in the same transaction as the change. Rows hold a keyed reference to the email (`metadata.emailRef`), never the email, a password, a hash, a code or a token.
