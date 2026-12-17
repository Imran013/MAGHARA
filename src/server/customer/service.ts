import 'server-only';
import { and, eq, gt, inArray, isNotNull, isNull } from 'drizzle-orm';
import { authTokens, consentRecord, customerSessions, customers } from '@/db/schema';
import type {
  EmailChangeBody,
  EmailChangeConfirmBody,
  PasswordChangeBody,
} from '@/contracts/account';
import type { LoginBody, PasswordResetConfirmBody, RegisterBody } from '@/contracts/customer-auth';
import { writeAudit, type AuditRequestMeta } from '../audit';
import type { CustomerPrincipal, Db } from '../context';
import type { Mailer } from '../mail';
import {
  clear,
  failClosed,
  hit,
  lockRemainingMs,
  recordFailureSpike,
  setLock,
  windowRetryAfter,
} from '../ratelimit';
import {
  AppError,
  checkPasswordPolicy,
  dummyHash,
  emailLockId,
  emailPseudonym,
  generateToken,
  hashPassword,
  isUniqueViolation,
  needsRehash,
  normalizeEmail,
  sha256,
  verifyPassword,
  type PasswordProblem,
} from '../shared';
import {
  CUSTOMER_PASSWORD_MIN,
  EMAIL_CHANGE_LIMIT,
  EMAIL_CHANGE_TTL_MS,
  EMAIL_CHANGE_WINDOW_MS,
  HOURLY_LIMIT,
  HOURLY_WINDOW_MS,
  IP_LIMIT,
  IP_WINDOW_MS,
  LOCK_DURATION_MS,
  LOCK_THRESHOLD,
  LOCK_WINDOW_MS,
  PASSWORD_CHANGE_LIMIT,
  PASSWORD_CHANGE_WINDOW_MS,
  RESEND_ACCOUNT_WINDOW_MS,
  RESET_TTL_MS,
  PRIVACY_NOTICE_VERSION,
  TERMS_VERSION,
  VERIFY_TTL_MS,
} from './constants';
import {
  accountExistsMail,
  asMailLocale,
  emailChangeMail,
  emailChangeRequestedMail,
  emailChangedMail,
  passwordChangedMail,
  resetMail,
  verifyMail,
} from './mail';
import {
  createCustomerSession,
  revokeAllCustomerSessions,
  revokeCustomerByToken,
  type CreatedCustomerSession,
  type SessionClient,
} from './sessions';

export interface CustomerAuthConfig {
  /** `LOG_HMAC_KEY`: pseudonymises emails in audit metadata. */
  readonly hmacKey?: Uint8Array | undefined;
}

export interface CustomerRequest extends AuditRequestMeta, SessionClient {
  readonly now: Date;
}

export interface MailDeps {
  readonly mailer: Mailer;
  /** `APP_ORIGIN`: base of the links in mails (never taken from a request header). */
  readonly appOrigin: string;
  /** Called with the error class name when a background step fails (never message or address). */
  readonly onBackgroundError?: (errorType: string) => void;
}

const errorType = (e: unknown) => (e instanceof Error ? e.name : 'NonError');

/** Starts a mail without waiting for it, so existing and unknown emails answer in the same time. */
export function dispatch(deps: MailDeps, message: Parameters<Mailer['send']>[0]): void {
  deps.mailer.send(message).catch((error: unknown) => deps.onBackgroundError?.(errorType(error)));
}

export const rateLimited = (now: Date, windowMs: number) =>
  new AppError('rate-limited', 'Too many requests. Try again shortly.', undefined, {
    retryAfterSeconds: windowRetryAfter(now, windowMs),
  });

export const lockKeys = (email: string) => {
  const id = emailLockId(email);
  return { fail: `login-fail:customer:${id}`, lock: `login-lock:customer:${id}` };
};

/** Per-IP budget per minute, one bucket per scope (login, confirm endpoints). */
export async function limitIp(
  db: Db,
  req: CustomerRequest,
  scope:
    | 'login'
    | 'verify'
    | 'reset-confirm'
    | 'password-change'
    | 'account-deletion'
    | 'email-change'
    | 'email-change-confirm',
): Promise<void> {
  const count = await failClosed(() =>
    hit(db, `customer-${scope}-ip:${req.ip ?? 'unknown'}`, IP_WINDOW_MS, req.now),
  );
  if (count > IP_LIMIT) throw rateLimited(req.now, IP_WINDOW_MS);
}

/** 5/hour per IP and per normalised email; every request counts, account or not (SEC-25). */
async function limitHourly(
  db: Db,
  req: CustomerRequest,
  scope: 'register' | 'reset-request' | 'verify-resend',
  email: string,
): Promise<void> {
  const perIp = await failClosed(() =>
    hit(db, `customer-${scope}-ip:${req.ip ?? 'unknown'}`, HOURLY_WINDOW_MS, req.now),
  );
  const perEmail = await failClosed(() =>
    hit(db, `customer-${scope}-email:${emailLockId(email)}`, HOURLY_WINDOW_MS, req.now),
  );
  if (perIp > HOURLY_LIMIT || perEmail > HOURLY_LIMIT) throw rateLimited(req.now, HOURLY_WINDOW_MS);
}

/** Over-limit is rejected before any hash runs. Used by login only: reset never calls it (SEC-26). */
async function assertNotLocked(db: Db, email: string, now: Date): Promise<void> {
  const remaining = await failClosed(() =>
    lockRemainingMs(db, lockKeys(email).lock, LOCK_DURATION_MS, now),
  );
  if (remaining > 0) {
    throw new AppError('account-locked', 'Too many failed attempts. Try again later.', undefined, {
      retryAfterSeconds: Math.ceil(remaining / 1000),
    });
  }
}

/** Counts one failure for the email; the fifth in 15 minutes starts a 15-minute lock. */
async function recordFailure(
  tx: Db,
  cfg: CustomerAuthConfig,
  req: CustomerRequest,
  input: { email: string; customerId: string | null },
): Promise<void> {
  const keys = lockKeys(input.email);
  const count = await hit(tx, keys.fail, LOCK_WINDOW_MS, req.now);
  await recordFailureSpike(tx, 'customer', req.now, req);
  const ref = emailPseudonym(input.email, cfg.hmacKey);
  const metadata = ref ? { emailRef: ref } : {};
  await writeAudit(tx, {
    actor: { type: 'customer', id: input.customerId },
    action: 'auth.customer.login.failed',
    entityType: 'customer',
    entityId: input.customerId,
    metadata,
    request: req,
  });
  if (
    count >= LOCK_THRESHOLD &&
    (await lockRemainingMs(tx, keys.lock, LOCK_DURATION_MS, req.now)) === 0
  ) {
    await setLock(tx, keys.lock, req.now);
    await writeAudit(tx, {
      actor: { type: 'customer', id: input.customerId },
      action: 'auth.customer.login.locked',
      entityType: 'customer',
      entityId: input.customerId,
      metadata,
      request: req,
    });
  }
}

/** Supersedes unused tokens of a purpose and stores a fresh one; returns the raw token. */
async function issueToken(
  tx: Db,
  input: {
    customerId: string;
    purpose: 'email_verify' | 'password_reset' | 'email_change';
    ttlMs: number;
    now: Date;
    /** Required for `email_change` (DB CHECK), absent otherwise. */
    targetEmail?: string;
  },
): Promise<string> {
  const token = generateToken();
  await tx
    .update(authTokens)
    .set({ usedAt: input.now })
    .where(
      and(
        eq(authTokens.customerId, input.customerId),
        eq(authTokens.purpose, input.purpose),
        isNull(authTokens.usedAt),
      ),
    );
  await tx.insert(authTokens).values({
    purpose: input.purpose,
    tokenHash: sha256(token),
    customerId: input.customerId,
    targetEmail: input.targetEmail ?? null,
    createdAt: input.now,
    expiresAt: new Date(input.now.getTime() + input.ttlMs),
  });
  return token;
}

// ---------------------------------------------------------------------------------------------
// Registration (S1.6) and email verification (S1.9)
// ---------------------------------------------------------------------------------------------

export type RegisterResult = { ok: true } | { ok: false; reason: PasswordProblem };

/**
 * `POST /auth/register`. A new address gets an `active`, unverified account, a 24 h verification
 * token and a mail. An address that already has an account gets an "account exists" mail instead.
 * The caller sees the same 202 either way (SEC-25), after the same argon2 work. Terms acceptance
 * and the marketing choice are stored on the account row in the same transaction.
 */
export async function registerCustomer(
  db: Db,
  cfg: CustomerAuthConfig,
  req: CustomerRequest,
  deps: MailDeps,
  input: RegisterBody,
): Promise<RegisterResult> {
  const email = normalizeEmail(input.email);
  await limitHourly(db, req, 'register', email);
  const problem = checkPasswordPolicy(
    input.password,
    { email, fullName: input.fullName },
    CUSTOMER_PASSWORD_MIN,
  );
  if (problem !== null) return { ok: false, reason: problem };

  // Same hashing cost whether or not the address is taken.
  const passwordHash = await hashPassword(input.password, 'customer');
  const locale = input.locale ?? 'az';
  const now = req.now;

  let created: { id: string; token: string } | null = null;
  try {
    created = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.email, email));
      if (existing) return null;
      const [row] = await tx
        .insert(customers)
        .values({
          email,
          passwordHash,
          fullName: input.fullName,
          phone: input.phone ?? null,
          marketingConsent: input.marketingConsent,
          marketingConsentAt: input.marketingConsent ? now : null,
          termsAcceptedAt: now,
          termsVersion: TERMS_VERSION,
          preferredLocale: locale,
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: customers.id });
      if (!row) throw new Error('customer insert returned no row');
      // Append-only ledger row for the marketing choice (granted or not); id and recorded_at are set
      // by the DB trigger. The CHECK set has no `terms` purpose: terms acceptance lives on the
      // customer row (terms_accepted_at + terms_version).
      await tx.insert(consentRecord).values({
        customerId: row.id,
        purpose: 'marketing_email',
        granted: input.marketingConsent,
        noticeVersion: PRIVACY_NOTICE_VERSION,
        source: 'registration',
        requestId: req.requestId?.slice(0, 128) ?? null,
      });
      const token = await issueToken(tx, {
        customerId: row.id,
        purpose: 'email_verify',
        ttlMs: VERIFY_TTL_MS,
        now,
      });
      const ref = emailPseudonym(email, cfg.hmacKey);
      await writeAudit(tx, {
        actor: { type: 'customer', id: row.id },
        action: 'auth.customer.registered',
        entityType: 'customer',
        entityId: row.id,
        metadata: {
          termsAccepted: true,
          marketingConsent: input.marketingConsent,
          ...(ref ? { emailRef: ref } : {}),
        },
        request: req,
      });
      return { id: row.id, token };
    });
  } catch (error) {
    if (!isUniqueViolation(error, 'customers_email_uq')) throw error; // lost a race: treat as existing
  }

  if (created) {
    dispatch(
      deps,
      verifyMail({
        to: email,
        locale: asMailLocale(locale),
        appOrigin: deps.appOrigin,
        token: created.token,
      }),
    );
    return { ok: true };
  }
  const [existing] = await db
    .select({
      id: customers.id,
      fullName: customers.fullName,
      verifiedAt: customers.emailVerifiedAt,
      status: customers.status,
      locale: customers.preferredLocale,
    })
    .from(customers)
    .where(eq(customers.email, email));
  if (existing?.status === 'active') {
    dispatch(
      deps,
      accountExistsMail({
        to: email,
        fullName: existing.verifiedAt === null ? null : existing.fullName,
        locale: asMailLocale(existing.locale),
        appOrigin: deps.appOrigin,
      }),
    );
  }
  return { ok: true };
}

export type VerifyEmailResult = 'verified' | 'already_verified' | 'invalid';

/**
 * `POST /auth/verify-email`: consumes the token (single use, 24 h) and marks the address verified.
 * Does not sign in. A used or expired token of an account that is already verified answers
 * `already_verified` (neutral success; the caller holds the secret token, so nothing new leaks).
 * Unknown, other-purpose, superseded-while-unverified or inactive-account tokens are `invalid`.
 */
export async function confirmEmailVerification(
  db: Db,
  req: CustomerRequest,
  input: { token: string },
): Promise<VerifyEmailResult> {
  await limitIp(db, req, 'verify');
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(authTokens)
      .set({ usedAt: req.now })
      .where(
        and(
          eq(authTokens.tokenHash, sha256(input.token)),
          eq(authTokens.purpose, 'email_verify'),
          isNull(authTokens.usedAt),
          gt(authTokens.expiresAt, req.now),
        ),
      )
      .returning({ customerId: authTokens.customerId });
    if (!claimed?.customerId) {
      const [stale] = await tx
        .select({ id: customers.id })
        .from(authTokens)
        .innerJoin(customers, eq(customers.id, authTokens.customerId))
        .where(
          and(
            eq(authTokens.tokenHash, sha256(input.token)),
            eq(authTokens.purpose, 'email_verify'),
            eq(customers.status, 'active'),
            isNotNull(customers.emailVerifiedAt),
          ),
        );
      return stale ? 'already_verified' : 'invalid';
    }
    const updated = await tx
      .update(customers)
      .set({ emailVerifiedAt: req.now, updatedAt: req.now })
      .where(
        and(
          eq(customers.id, claimed.customerId),
          eq(customers.status, 'active'),
          isNull(customers.emailVerifiedAt),
        ),
      )
      .returning({ id: customers.id });
    if (updated.length === 0) {
      // Already verified is fine; a disabled or anonymised account is not "verified".
      const [account] = await tx
        .select({ status: customers.status })
        .from(customers)
        .where(eq(customers.id, claimed.customerId));
      if (account?.status !== 'active') return 'invalid';
    }
    await writeAudit(tx, {
      actor: { type: 'customer', id: claimed.customerId },
      action: 'auth.customer.email_verified',
      entityType: 'customer',
      entityId: claimed.customerId,
      metadata: { alreadyVerified: updated.length === 0 },
      request: req,
    });
    return updated.length === 0 ? 'already_verified' : 'verified';
  });
}

/**
 * `POST /auth/verify-email/resend` (signed-in customer): always 202. Limited to 5/hour per IP and
 * per email plus 1/min per account. A verified account gets no mail. Earlier unused tokens stop working.
 */
export async function resendVerification(
  db: Db,
  req: CustomerRequest,
  deps: MailDeps,
  principal: CustomerPrincipal,
  input: { locale?: 'az' | 'en' | undefined },
): Promise<void> {
  await limitHourly(db, req, 'verify-resend', principal.email);
  const perAccount = await failClosed(() =>
    hit(
      db,
      `customer-verify-resend-acct:${principal.customerId}`,
      RESEND_ACCOUNT_WINDOW_MS,
      req.now,
    ),
  );
  if (perAccount > 1) throw rateLimited(req.now, RESEND_ACCOUNT_WINDOW_MS);
  if (principal.emailVerified) return;

  const token = await db.transaction(async (tx) => {
    const issued = await issueToken(tx, {
      customerId: principal.customerId,
      purpose: 'email_verify',
      ttlMs: VERIFY_TTL_MS,
      now: req.now,
    });
    await writeAudit(tx, {
      actor: { type: 'customer', id: principal.customerId },
      action: 'auth.customer.verification.resent',
      entityType: 'customer',
      entityId: principal.customerId,
      request: req,
    });
    return issued;
  });
  dispatch(
    deps,
    verifyMail({
      to: principal.email,
      locale: asMailLocale(input.locale ?? principal.preferredLocale),
      appOrigin: deps.appOrigin,
      token,
    }),
  );
}

// ---------------------------------------------------------------------------------------------
// Login / logout (S1.7)
// ---------------------------------------------------------------------------------------------

export type LoginResult =
  { ok: true; session: CreatedCustomerSession; customerId: string } | { ok: false };

/**
 * `POST /auth/login`. Unknown, wrong-password, `disabled` and anonymised accounts all return
 * `{ ok: false }` after the same hashing work (SEC-25). The lock is keyed by the submitted email
 * whether or not an account exists. Unverified accounts may sign in. A successful login rotates:
 * the presented session is revoked and a fresh token is issued (SEC-35).
 */
export async function loginCustomer(
  db: Db,
  cfg: CustomerAuthConfig,
  req: CustomerRequest,
  input: LoginBody & { presentedToken?: string | undefined },
): Promise<LoginResult> {
  await limitIp(db, req, 'login');
  await assertNotLocked(db, input.email, req.now);

  const [user] = await db
    .select({
      id: customers.id,
      status: customers.status,
      passwordHash: customers.passwordHash,
    })
    .from(customers)
    .where(eq(customers.email, normalizeEmail(input.email)));

  const storedHash = user?.status === 'active' ? user.passwordHash : null;
  const verified = await verifyPassword(
    storedHash ?? (await dummyHash()),
    input.password,
    'customer',
  );
  if (user === undefined || storedHash === null || !verified) {
    await db.transaction((tx) =>
      recordFailure(tx, cfg, req, { email: input.email, customerId: user?.id ?? null }),
    );
    return { ok: false };
  }

  const upgraded = needsRehash(storedHash) ? await hashPassword(input.password, 'customer') : null;
  const session = await db.transaction(async (tx) => {
    // A change, reset or disable may have committed since the verification: re-check under the lock.
    const [fresh] = await tx
      .select({ passwordHash: customers.passwordHash, status: customers.status })
      .from(customers)
      .where(eq(customers.id, user.id))
      .for('no key update');
    if (fresh?.status !== 'active' || fresh.passwordHash !== storedHash) return null;
    if (upgraded !== null) {
      await tx.update(customers).set({ passwordHash: upgraded }).where(eq(customers.id, user.id));
    }
    if (input.presentedToken !== undefined) {
      await revokeCustomerByToken(tx, input.presentedToken, req.now);
    }
    await clear(tx, lockKeys(input.email).fail);
    const created = await createCustomerSession(tx, {
      customerId: user.id,
      now: req.now,
      client: req,
    });
    await tx.update(customers).set({ lastLoginAt: req.now }).where(eq(customers.id, user.id));
    await writeAudit(tx, {
      actor: { type: 'customer', id: user.id },
      action: 'auth.customer.login.ok',
      entityType: 'customer',
      entityId: user.id,
      request: req,
    });
    return created;
  });
  if (session === null) return { ok: false };
  return { ok: true, session, customerId: user.id };
}

/** `POST /auth/logout`: revokes the session the cookie points to, if it is live. Never fails. */
export async function logoutCustomer(
  db: Db,
  req: CustomerRequest,
  token: string | undefined,
): Promise<void> {
  if (token === undefined) return;
  await db.transaction(async (tx) => {
    const revoked = await revokeCustomerByToken(tx, token, req.now);
    if (!revoked) return;
    await writeAudit(tx, {
      actor: { type: 'customer', id: revoked.customerId },
      action: 'auth.customer.logout',
      entityType: 'customer',
      entityId: revoked.customerId,
      request: req,
    });
  });
}

/** `POST /auth/logout-all`: revokes every session of the signed-in customer, this one included. */
export async function logoutAllCustomerSessions(
  db: Db,
  req: CustomerRequest,
  principal: CustomerPrincipal,
): Promise<void> {
  await db.transaction(async (tx) => {
    await revokeAllCustomerSessions(tx, principal.customerId, req.now);
    await writeAudit(tx, {
      actor: { type: 'customer', id: principal.customerId },
      action: 'auth.customer.logout_all',
      entityType: 'customer',
      entityId: principal.customerId,
      request: req,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Password reset (S1.8)
// ---------------------------------------------------------------------------------------------

/**
 * `POST /auth/password-reset`: the caller always gets the same answer. Only an `active` account
 * with a password gets a token (1 h, single use; earlier unused reset tokens stop working) and a
 * mail, both created in the background so existing and unknown emails wait the same time.
 * The login lock is deliberately not consulted: a locked account can always reset (SEC-26).
 */
export async function requestCustomerPasswordReset(
  db: Db,
  cfg: CustomerAuthConfig,
  req: CustomerRequest,
  deps: MailDeps,
  input: { email: string; locale?: 'az' | 'en' | undefined },
): Promise<void> {
  const email = normalizeEmail(input.email);
  await limitHourly(db, req, 'reset-request', email);
  const [user] = await db
    .select({
      id: customers.id,
      email: customers.email,
      fullName: customers.fullName,
      verifiedAt: customers.emailVerifiedAt,
      status: customers.status,
      passwordHash: customers.passwordHash,
      locale: customers.preferredLocale,
    })
    .from(customers)
    .where(eq(customers.email, email));
  if (user?.status !== 'active' || user.passwordHash === null) return;

  void (async () => {
    const token = await db.transaction(async (tx) => {
      const issued = await issueToken(tx, {
        customerId: user.id,
        purpose: 'password_reset',
        ttlMs: RESET_TTL_MS,
        now: req.now,
      });
      const ref = emailPseudonym(email, cfg.hmacKey);
      await writeAudit(tx, {
        actor: { type: 'customer', id: user.id },
        action: 'auth.customer.password_reset.requested',
        entityType: 'customer',
        entityId: user.id,
        ...(ref ? { metadata: { emailRef: ref } } : {}),
        request: req,
      });
      return issued;
    });
    dispatch(
      deps,
      resetMail({
        to: user.email,
        fullName: user.verifiedAt === null ? null : user.fullName,
        locale: asMailLocale(input.locale ?? user.locale),
        appOrigin: deps.appOrigin,
        token,
      }),
    );
  })().catch((error: unknown) => deps.onBackgroundError?.(errorType(error)));
}

export type ResetResult = { ok: true } | { ok: false; reason: 'invalid_token' | PasswordProblem };

/** Thrown inside the transaction when the token claim loses a race. */
class Abort extends Error {}

/**
 * `POST /auth/password-reset/confirm`: on success, in one transaction: token consumed, other reset
 * tokens voided, password replaced, every session revoked, login lock cleared, audit written. It
 * does not sign in; a notification mail follows the commit (SEC-29).
 */
export async function confirmCustomerPasswordReset(
  db: Db,
  req: CustomerRequest,
  deps: MailDeps,
  input: PasswordResetConfirmBody,
): Promise<ResetResult> {
  await limitIp(db, req, 'reset-confirm');
  const valid = and(
    eq(authTokens.tokenHash, sha256(input.token)),
    eq(authTokens.purpose, 'password_reset'),
    isNull(authTokens.usedAt),
    gt(authTokens.expiresAt, req.now),
  );
  const [found] = await db
    .select({
      customerId: customers.id,
      email: customers.email,
      fullName: customers.fullName,
      verifiedAt: customers.emailVerifiedAt,
      locale: customers.preferredLocale,
    })
    .from(authTokens)
    .innerJoin(customers, eq(customers.id, authTokens.customerId))
    .where(and(valid, eq(customers.status, 'active')));
  if (!found) return { ok: false, reason: 'invalid_token' };

  const problem = checkPasswordPolicy(
    input.newPassword,
    { email: found.email, fullName: found.fullName },
    CUSTOMER_PASSWORD_MIN,
  );
  if (problem !== null) return { ok: false, reason: problem };

  const passwordHash = await hashPassword(input.newPassword, 'customer');
  try {
    await db.transaction(async (tx) => {
      const claimed = await tx
        .update(authTokens)
        .set({ usedAt: req.now })
        .where(valid)
        .returning({ id: authTokens.id });
      if (claimed.length === 0) throw new Abort('token already used');
      const updated = await tx
        .update(customers)
        .set({ passwordHash, updatedAt: req.now })
        .where(and(eq(customers.id, found.customerId), eq(customers.status, 'active')))
        .returning({ id: customers.id });
      if (updated.length === 0) throw new Abort('account no longer active');
      await tx
        .update(authTokens)
        .set({ usedAt: req.now })
        .where(
          and(
            eq(authTokens.customerId, found.customerId),
            eq(authTokens.purpose, 'password_reset'),
            isNull(authTokens.usedAt),
          ),
        );
      await revokeAllCustomerSessions(tx, found.customerId, req.now);
      const keys = lockKeys(found.email);
      await clear(tx, keys.lock);
      await clear(tx, keys.fail);
      await writeAudit(tx, {
        actor: { type: 'customer', id: found.customerId },
        action: 'auth.customer.password_reset.completed',
        entityType: 'customer',
        entityId: found.customerId,
        request: req,
      });
    });
  } catch (error) {
    if (error instanceof Abort) return { ok: false, reason: 'invalid_token' };
    throw error;
  }
  dispatch(
    deps,
    passwordChangedMail({
      to: found.email,
      fullName: found.verifiedAt === null ? null : found.fullName,
      locale: asMailLocale(found.locale),
    }),
  );
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// Password change (S7.1)
// ---------------------------------------------------------------------------------------------

export type PasswordChangeResult =
  | { ok: true; session: CreatedCustomerSession }
  | { ok: false; reason: 'invalid_password' | PasswordProblem };

/**
 * `POST /account/password`: needs the current password. On success, in one transaction: password
 * replaced, every session revoked, a fresh one issued for this caller, unused reset tokens voided,
 * audit written; a notification mail follows. A concurrent reset, change or logout-all wins: this
 * request then changes nothing and answers 401.
 */
export async function changeCustomerPassword(
  db: Db,
  req: CustomerRequest,
  deps: MailDeps,
  principal: CustomerPrincipal,
  input: PasswordChangeBody,
): Promise<PasswordChangeResult> {
  const { customerId } = principal;
  const stale = () => new AppError('unauthenticated', 'Authentication required.');
  await limitIp(db, req, 'password-change');
  const attempts = await failClosed(() =>
    hit(db, `customer-password-change-acct:${customerId}`, PASSWORD_CHANGE_WINDOW_MS, req.now),
  );
  if (attempts > PASSWORD_CHANGE_LIMIT) throw rateLimited(req.now, PASSWORD_CHANGE_WINDOW_MS);

  const [user] = await db
    .select({ passwordHash: customers.passwordHash, locale: customers.preferredLocale })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.status, 'active')));
  const storedHash = user?.passwordHash;
  if (!user || !storedHash) throw stale();
  if (!(await verifyPassword(storedHash, input.currentPassword, 'customer'))) {
    await writeAudit(db, {
      actor: { type: 'customer', id: customerId },
      action: 'auth.customer.password_change.failed',
      entityType: 'customer',
      entityId: customerId,
      request: req,
    });
    return { ok: false, reason: 'invalid_password' };
  }
  const problem = checkPasswordPolicy(
    input.newPassword,
    { email: principal.email, fullName: principal.fullName },
    CUSTOMER_PASSWORD_MIN,
  );
  if (problem !== null) return { ok: false, reason: problem };

  const passwordHash = await hashPassword(input.newPassword, 'customer');
  const session = await db.transaction(async (tx) => {
    // Compare-and-set on the verified hash: throwing rolls the whole change back.
    const updated = await tx
      .update(customers)
      .set({ passwordHash, updatedAt: req.now })
      .where(
        and(
          eq(customers.id, customerId),
          eq(customers.status, 'active'),
          eq(customers.passwordHash, storedHash),
        ),
      )
      .returning({ id: customers.id });
    if (updated.length === 0) throw stale();
    const [current] = await tx
      .update(customerSessions)
      .set({ revokedAt: req.now })
      .where(and(eq(customerSessions.id, principal.sessionId), isNull(customerSessions.revokedAt)))
      .returning({ id: customerSessions.id });
    if (!current) throw stale();
    await revokeAllCustomerSessions(tx, customerId, req.now);
    await tx
      .update(authTokens)
      .set({ usedAt: req.now })
      .where(
        and(
          eq(authTokens.customerId, customerId),
          eq(authTokens.purpose, 'password_reset'),
          isNull(authTokens.usedAt),
        ),
      );
    const created = await createCustomerSession(tx, { customerId, now: req.now, client: req });
    await writeAudit(tx, {
      actor: { type: 'customer', id: customerId },
      action: 'auth.customer.password_change.completed',
      entityType: 'customer',
      entityId: customerId,
      request: req,
    });
    return created;
  });
  dispatch(
    deps,
    passwordChangedMail({
      to: principal.email,
      fullName: principal.emailVerified ? principal.fullName : null,
      locale: asMailLocale(user.locale),
    }),
  );
  return { ok: true, session };
}

// ---------------------------------------------------------------------------------------------
// Email change (S7.1)
// ---------------------------------------------------------------------------------------------

export type EmailChangeResult = { ok: true } | { ok: false; reason: 'invalid_password' };

/**
 * `POST /account/email-change`: needs the current password. A taken or unchanged address answers
 * exactly like a free one (no token; the holder gets the "account exists" mail), so the response
 * never reveals whether an address is registered. A new request voids the earlier unused one.
 */
export async function requestEmailChange(
  db: Db,
  req: CustomerRequest,
  deps: MailDeps,
  principal: CustomerPrincipal,
  input: EmailChangeBody,
): Promise<EmailChangeResult> {
  const { customerId } = principal;
  await limitIp(db, req, 'email-change');
  const attempts = await failClosed(() =>
    hit(db, `customer-email-change-acct:${customerId}`, EMAIL_CHANGE_WINDOW_MS, req.now),
  );
  if (attempts > EMAIL_CHANGE_LIMIT) throw rateLimited(req.now, EMAIL_CHANGE_WINDOW_MS);

  const [user] = await db
    .select({
      passwordHash: customers.passwordHash,
      locale: customers.preferredLocale,
      email: customers.email,
    })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.status, 'active')));
  if (!user?.passwordHash) throw new AppError('unauthenticated', 'Authentication required.');
  if (!(await verifyPassword(user.passwordHash, input.currentPassword, 'customer'))) {
    await writeAudit(db, {
      actor: { type: 'customer', id: customerId },
      action: 'account.email.change_failed',
      entityType: 'customer',
      entityId: customerId,
      request: req,
    });
    return { ok: false, reason: 'invalid_password' };
  }

  const target = normalizeEmail(input.newEmail);
  const locale = asMailLocale(input.locale ?? user.locale);
  const [holder] = await db
    .select({
      id: customers.id,
      fullName: customers.fullName,
      verifiedAt: customers.emailVerifiedAt,
      status: customers.status,
      locale: customers.preferredLocale,
    })
    .from(customers)
    .where(eq(customers.email, target));
  if (holder) {
    if (holder.id !== customerId && holder.status === 'active') {
      dispatch(
        deps,
        accountExistsMail({
          to: target,
          fullName: holder.verifiedAt === null ? null : holder.fullName,
          locale: asMailLocale(holder.locale),
          appOrigin: deps.appOrigin,
        }),
      );
    }
    return { ok: true };
  }

  // issueToken voids the customer's earlier unused tokens of the same purpose.
  const token = await db.transaction(async (tx) => {
    const issued = await issueToken(tx, {
      customerId,
      purpose: 'email_change',
      ttlMs: EMAIL_CHANGE_TTL_MS,
      now: req.now,
      targetEmail: target,
    });
    await writeAudit(tx, {
      actor: { type: 'customer', id: customerId },
      action: 'account.email.change_requested',
      entityType: 'customer',
      entityId: customerId,
      request: req,
    });
    return issued;
  });
  dispatch(deps, emailChangeMail({ to: target, locale, appOrigin: deps.appOrigin, token }));
  dispatch(
    deps,
    emailChangeRequestedMail({
      to: user.email,
      fullName: principal.emailVerified ? principal.fullName : null,
      locale,
    }),
  );
  return { ok: true };
}

/**
 * `POST /auth/email-change/confirm`: in one transaction the token is consumed (single use, 24 h),
 * the address replaced and marked verified, every session revoked and the audit row written (no
 * address in it). An address taken meanwhile, or any other bad token, answers `invalid`.
 */
export async function confirmEmailChange(
  db: Db,
  req: CustomerRequest,
  deps: MailDeps,
  input: EmailChangeConfirmBody,
): Promise<'changed' | 'invalid'> {
  await limitIp(db, req, 'email-change-confirm');
  let old: { email: string; fullName: string; verified: boolean; locale: string };
  try {
    old = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(authTokens)
        .set({ usedAt: req.now })
        .where(
          and(
            eq(authTokens.tokenHash, sha256(input.token)),
            eq(authTokens.purpose, 'email_change'),
            isNull(authTokens.usedAt),
            gt(authTokens.expiresAt, req.now),
          ),
        )
        .returning({ customerId: authTokens.customerId, target: authTokens.targetEmail });
      if (!claimed?.customerId || !claimed.target) throw new Abort('no such token');
      const [before] = await tx
        .select({
          email: customers.email,
          fullName: customers.fullName,
          verifiedAt: customers.emailVerifiedAt,
          locale: customers.preferredLocale,
        })
        .from(customers)
        .where(and(eq(customers.id, claimed.customerId), eq(customers.status, 'active')))
        .for('update');
      if (!before) throw new Abort('account no longer active');
      await tx
        .update(customers)
        .set({ email: claimed.target, emailVerifiedAt: req.now, updatedAt: req.now })
        .where(eq(customers.id, claimed.customerId));
      await tx
        .update(authTokens)
        .set({ usedAt: req.now })
        .where(
          and(
            eq(authTokens.customerId, claimed.customerId),
            isNull(authTokens.usedAt),
            inArray(authTokens.purpose, ['email_change', 'email_verify', 'password_reset']),
          ),
        );
      await revokeAllCustomerSessions(tx, claimed.customerId, req.now);
      await writeAudit(tx, {
        actor: { type: 'customer', id: claimed.customerId },
        action: 'account.email.changed',
        entityType: 'customer',
        entityId: claimed.customerId,
        request: req,
      });
      return {
        email: before.email,
        fullName: before.fullName,
        verified: before.verifiedAt !== null,
        locale: before.locale,
      };
    });
  } catch (error) {
    // A lost token race, an inactive account, or the address taken since the request.
    if (error instanceof Abort || isUniqueViolation(error, 'customers_email_uq')) return 'invalid';
    throw error;
  }
  dispatch(
    deps,
    emailChangedMail({
      to: old.email,
      fullName: old.verified ? old.fullName : null,
      locale: asMailLocale(old.locale),
    }),
  );
  return 'changed';
}
