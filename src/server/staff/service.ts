import 'server-only';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { authTokens, staffRecoveryCodes, staffRoles, staffUsers } from '@/db/schema';
import { writeAudit, type AuditRequestMeta } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { clear, hit, lockRemainingMs, setLock, windowRetryAfter } from '../ratelimit';
import { AppError } from '../shared';
import {
  IP_LIMIT,
  IP_WINDOW_MS,
  LOCK_DURATION_MS,
  LOCK_THRESHOLD,
  LOCK_WINDOW_MS,
  PARTIAL_ATTEMPT_LIMIT,
} from './constants';
import {
  checkNewPassword,
  dummyHash,
  hashPassword,
  needsRehash,
  verifyPassword,
  type PasswordProblem,
} from './password';
import {
  createSession,
  refreshTwoFactor,
  revokeByToken,
  revokeSession,
  type CreatedSession,
  type SessionClient,
} from './sessions';
import { emailLockId, emailPseudonym, normalizeEmail, sha256 } from './tokens';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  matchTotp,
  newTotpSecret,
  otpauthUri,
  secretToBase32,
  type TotpKey,
} from './totp';

export interface StaffAuthConfig {
  readonly totp: TotpKey;
  /** `LOG_HMAC_KEY`: pseudonymises emails in audit metadata. */
  readonly hmacKey?: Uint8Array | undefined;
}

export interface AuthRequest extends AuditRequestMeta, SessionClient {
  readonly now: Date;
}

export const lockKeys = (email: string) => {
  const id = emailLockId(email);
  return { fail: `login-fail:staff:${id}`, lock: `login-lock:staff:${id}` };
};

/** Security buckets fail closed: a database fault becomes 503, never "allowed" (ADR-019). */
export async function failClosed<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('service-unavailable', 'The service is temporarily unavailable.');
  }
}

/** 5 requests/min/IP across login, TOTP, enrolment, step-up and recovery (api-contracts section 3). */
export async function limitIp(
  db: Db,
  req: AuthRequest,
  scope: 'auth' | 'invite' | 'reset',
): Promise<void> {
  const count = await failClosed(() =>
    hit(db, `staff-${scope}-ip:${req.ip ?? 'unknown'}`, IP_WINDOW_MS, req.now),
  );
  if (count > IP_LIMIT) {
    throw new AppError('rate-limited', 'Too many requests. Try again shortly.', undefined, {
      retryAfterSeconds: windowRetryAfter(req.now, IP_WINDOW_MS),
    });
  }
}

/** Over-limit is rejected before any hash or code check runs. */
export async function assertNotLocked(db: Db, email: string, now: Date): Promise<void> {
  const remaining = await failClosed(() =>
    lockRemainingMs(db, lockKeys(email).lock, LOCK_DURATION_MS, now),
  );
  if (remaining > 0) {
    throw new AppError('account-locked', 'Too many failed attempts. Try again later.', undefined, {
      retryAfterSeconds: Math.ceil(remaining / 1000),
    });
  }
}

/**
 * Counts one failure for the email; the fifth in 15 minutes starts a 15-minute lock and audits it.
 * Runs in the caller's transaction so counter, lock and audit rows commit together.
 */
export async function recordFailure(
  tx: Db,
  cfg: StaffAuthConfig,
  req: AuthRequest,
  input: {
    email: string;
    action: string;
    userId: string | null;
    sessionId?: string;
  },
): Promise<void> {
  const keys = lockKeys(input.email);
  const count = await hit(tx, keys.fail, LOCK_WINDOW_MS, req.now);
  const ref = emailPseudonym(input.email, cfg.hmacKey);
  const metadata = ref ? { emailRef: ref } : {};
  await writeAudit(tx, {
    actor: { type: 'staff', id: input.userId },
    action: input.action,
    entityType: 'staff_user',
    entityId: input.userId,
    metadata,
    request: req,
  });
  if (count >= LOCK_THRESHOLD) {
    const remaining = await lockRemainingMs(tx, keys.lock, LOCK_DURATION_MS, req.now);
    if (remaining === 0) {
      await setLock(tx, keys.lock, req.now);
      await writeAudit(tx, {
        actor: { type: 'staff', id: input.userId },
        action: 'auth.staff.login.locked',
        entityType: 'staff_user',
        entityId: input.userId,
        metadata,
        request: req,
      });
    }
  }
  if (input.sessionId !== undefined) {
    const attempts = await hit(tx, `totp-fail:staff:${input.sessionId}`, LOCK_WINDOW_MS, req.now);
    if (attempts >= PARTIAL_ATTEMPT_LIMIT) await revokeSession(tx, input.sessionId, req.now);
  }
}

// ---------------------------------------------------------------------------------------------
// Password step
// ---------------------------------------------------------------------------------------------

export type LoginResult =
  { ok: true; session: CreatedSession; method: 'verify' | 'enroll' } | { ok: false };

/**
 * Password step. Wrong password, unknown email, `invited` and `disabled` accounts all return the
 * same `{ ok: false }` after the same amount of hashing work (SEC-25, SEC-38).
 */
export async function loginWithPassword(
  db: Db,
  cfg: StaffAuthConfig,
  req: AuthRequest,
  input: { email: string; password: string; presentedToken?: string | undefined },
): Promise<LoginResult> {
  await limitIp(db, req, 'auth');
  await assertNotLocked(db, input.email, req.now);

  const [user] = await db
    .select({
      id: staffUsers.id,
      status: staffUsers.status,
      passwordHash: staffUsers.passwordHash,
      totpEnabledAt: staffUsers.totpEnabledAt,
    })
    .from(staffUsers)
    .where(eq(staffUsers.email, normalizeEmail(input.email)));

  // Unknown, `invited` and `disabled` accounts verify against a dummy hash: same work, same answer.
  const storedHash = user?.status === 'active' ? user.passwordHash : null;
  const verified = await verifyPassword(storedHash ?? (await dummyHash()), input.password);
  if (user === undefined || storedHash === null || !verified) {
    await db.transaction((tx) =>
      recordFailure(tx, cfg, req, {
        email: input.email,
        action: 'auth.staff.login.failed',
        userId: user?.id ?? null,
      }),
    );
    return { ok: false };
  }

  const upgraded = needsRehash(storedHash) ? await hashPassword(input.password) : null;
  const session = await db.transaction(async (tx) => {
    if (upgraded !== null) {
      await tx.update(staffUsers).set({ passwordHash: upgraded }).where(eq(staffUsers.id, user.id));
    }
    if (input.presentedToken !== undefined) await revokeByToken(tx, input.presentedToken, req.now);
    await clear(tx, lockKeys(input.email).fail);
    const created = await createSession(tx, {
      staffUserId: user.id,
      now: req.now,
      partial: true,
      client: req,
    });
    await writeAudit(tx, {
      actor: { type: 'staff', id: user.id },
      action: 'auth.staff.login.password_ok',
      entityType: 'staff_user',
      entityId: user.id,
      request: req,
    });
    return created;
  });
  return { ok: true, session, method: user.totpEnabledAt === null ? 'enroll' : 'verify' };
}

// ---------------------------------------------------------------------------------------------
// Second factor
// ---------------------------------------------------------------------------------------------

export type SecondFactorInput = { totpCode: string } | { recoveryCode: string };
export type SecondFactorResult = { ok: true; session: CreatedSession | null } | { ok: false };

/**
 * Completes a partial session (`purpose: 'login'`, rotates the token) or refreshes the step-up
 * window of a full one (`purpose: 'step-up'`, no rotation, ADR-018). Used for both TOTP and
 * recovery codes; failures count toward the email lock and the partial-session attempt cap.
 */
export async function verifySecondFactor(
  db: Db,
  cfg: StaffAuthConfig,
  req: AuthRequest,
  principal: StaffPrincipal,
  input: SecondFactorInput,
  purpose: 'login' | 'step-up',
): Promise<SecondFactorResult> {
  await limitIp(db, req, 'auth');
  await assertNotLocked(db, principal.email, req.now);

  const partial = purpose === 'login';
  const failure = async (action: string): Promise<SecondFactorResult> => {
    await db.transaction((tx) =>
      recordFailure(tx, cfg, req, {
        email: principal.email,
        action,
        userId: principal.userId,
        ...(partial ? { sessionId: principal.sessionId } : {}),
      }),
    );
    return { ok: false };
  };

  const succeed = async (tx: Db, via: 'totp' | 'recovery'): Promise<CreatedSession | null> => {
    let session: CreatedSession | null = null;
    if (partial) {
      await revokeSession(tx, principal.sessionId, req.now);
      session = await createSession(tx, {
        staffUserId: principal.userId,
        now: req.now,
        partial: false,
        client: req,
      });
      await tx
        .update(staffUsers)
        .set({ lastLoginAt: req.now })
        .where(eq(staffUsers.id, principal.userId));
      await clear(tx, lockKeys(principal.email).fail);
    } else {
      await refreshTwoFactor(tx, principal.sessionId, req.now);
    }
    await writeAudit(tx, {
      actor: { type: 'staff', id: principal.userId },
      action: partial ? 'auth.staff.login.ok' : 'auth.staff.step_up.ok',
      entityType: 'staff_user',
      entityId: principal.userId,
      metadata: { via },
      request: req,
    });
    if (via === 'recovery') {
      await writeAudit(tx, {
        actor: { type: 'staff', id: principal.userId },
        action: 'auth.staff.recovery_code.used',
        entityType: 'staff_user',
        entityId: principal.userId,
        request: req,
      });
    }
    return session;
  };

  if ('recoveryCode' in input) {
    const result = await db.transaction(async (tx) => {
      // One atomic UPDATE ... WHERE used_at IS NULL: a code works exactly once (SEC-40).
      const used = await tx
        .update(staffRecoveryCodes)
        .set({ usedAt: req.now })
        .where(
          and(
            eq(staffRecoveryCodes.staffUserId, principal.userId),
            eq(staffRecoveryCodes.codeHash, hashRecoveryCode(input.recoveryCode)),
            isNull(staffRecoveryCodes.usedAt),
          ),
        )
        .returning({ id: staffRecoveryCodes.id });
      if (used.length === 0) return null;
      return { session: await succeed(tx, 'recovery') };
    });
    return result === null ? failure('auth.staff.recovery_code.failed') : { ok: true, ...result };
  }

  const [row] = await db
    .select({
      secret: staffUsers.totpSecretEnc,
      keyId: staffUsers.totpKeyId,
      enabledAt: staffUsers.totpEnabledAt,
    })
    .from(staffUsers)
    .where(eq(staffUsers.id, principal.userId));
  const secret =
    row?.secret && row.keyId !== null && row.enabledAt !== null
      ? decryptTotpSecret(row.secret, principal.userId, row.keyId, cfg.totp)
      : null;
  const step = secret === null ? null : matchTotp(secret, input.totpCode, req.now);
  if (step === null) return failure('auth.staff.totp.failed');

  const result = await db.transaction(async (tx) => {
    // Replay guard: the step must be newer than the last accepted one, claimed atomically.
    const claimed = await tx
      .update(staffUsers)
      .set({ totpLastUsedStep: step })
      .where(
        and(
          eq(staffUsers.id, principal.userId),
          sql`(${staffUsers.totpLastUsedStep} IS NULL OR ${staffUsers.totpLastUsedStep} < ${step})`,
        ),
      )
      .returning({ id: staffUsers.id });
    if (claimed.length === 0) return null;
    return { session: await succeed(tx, 'totp') };
  });
  return result === null ? failure('auth.staff.totp.failed') : { ok: true, ...result };
}

// ---------------------------------------------------------------------------------------------
// Enrolment (forced on first login)
// ---------------------------------------------------------------------------------------------

export interface EnrollStart {
  /** Base32 secret and `otpauth://` URI: shown once, the QR is rendered locally by the client. */
  secret: string;
  otpauthUri: string;
}

/** Creates (or replaces) the pending TOTP secret; it activates only after a valid code. */
export async function startEnrollment(
  db: Db,
  cfg: StaffAuthConfig,
  req: AuthRequest,
  principal: StaffPrincipal,
): Promise<EnrollStart> {
  await limitIp(db, req, 'auth');
  if (principal.totpEnabled) throw new AppError('conflict', 'Two-factor is already enrolled.');
  const secret = newTotpSecret();
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(staffUsers)
      .set({
        totpSecretEnc: encryptTotpSecret(secret, principal.userId, cfg.totp),
        totpKeyId: cfg.totp.id,
      })
      .where(and(eq(staffUsers.id, principal.userId), isNull(staffUsers.totpEnabledAt)))
      .returning({ id: staffUsers.id });
    if (updated.length === 0) throw new AppError('conflict', 'Two-factor is already enrolled.');
    await writeAudit(tx, {
      actor: { type: 'staff', id: principal.userId },
      action: 'auth.staff.totp.enrol_started',
      entityType: 'staff_user',
      entityId: principal.userId,
      request: req,
    });
  });
  return { secret: secretToBase32(secret), otpauthUri: otpauthUri(secret, principal.email) };
}

export type EnrollConfirmResult =
  { ok: true; session: CreatedSession; recoveryCodes: string[] } | { ok: false };

/** Activates TOTP with a valid code, issues the recovery codes once and promotes the session. */
export async function confirmEnrollment(
  db: Db,
  cfg: StaffAuthConfig,
  req: AuthRequest,
  principal: StaffPrincipal,
  code: string,
): Promise<EnrollConfirmResult> {
  await limitIp(db, req, 'auth');
  await assertNotLocked(db, principal.email, req.now);
  if (principal.totpEnabled) throw new AppError('conflict', 'Two-factor is already enrolled.');

  const [row] = await db
    .select({ secret: staffUsers.totpSecretEnc, keyId: staffUsers.totpKeyId })
    .from(staffUsers)
    .where(and(eq(staffUsers.id, principal.userId), isNull(staffUsers.totpEnabledAt)));
  if (!row?.secret || row.keyId === null) {
    throw new AppError('conflict', 'Start enrolment first.');
  }
  const secret = decryptTotpSecret(row.secret, principal.userId, row.keyId, cfg.totp);
  const step = secret === null ? null : matchTotp(secret, code, req.now);
  if (step === null) {
    await db.transaction((tx) =>
      recordFailure(tx, cfg, req, {
        email: principal.email,
        action: 'auth.staff.totp.failed',
        userId: principal.userId,
        sessionId: principal.sessionId,
      }),
    );
    return { ok: false };
  }

  const codes = generateRecoveryCodes();
  const session = await db.transaction(async (tx) => {
    const activated = await tx
      .update(staffUsers)
      .set({ totpEnabledAt: req.now, totpLastUsedStep: step, lastLoginAt: req.now })
      .where(and(eq(staffUsers.id, principal.userId), isNull(staffUsers.totpEnabledAt)))
      .returning({ id: staffUsers.id });
    if (activated.length === 0) throw new AppError('conflict', 'Two-factor is already enrolled.');
    await tx.delete(staffRecoveryCodes).where(eq(staffRecoveryCodes.staffUserId, principal.userId));
    await tx
      .insert(staffRecoveryCodes)
      .values(codes.hashes.map((codeHash) => ({ staffUserId: principal.userId, codeHash })));
    await revokeSession(tx, principal.sessionId, req.now);
    const created = await createSession(tx, {
      staffUserId: principal.userId,
      now: req.now,
      partial: false,
      client: req,
    });
    await clear(tx, lockKeys(principal.email).fail);
    for (const action of [
      'auth.staff.totp.enrolled',
      'auth.staff.recovery_codes.generated',
      'auth.staff.login.ok',
    ]) {
      await writeAudit(tx, {
        actor: { type: 'staff', id: principal.userId },
        action,
        entityType: 'staff_user',
        entityId: principal.userId,
        request: req,
      });
    }
    return created;
  });
  return { ok: true, session, recoveryCodes: codes.display };
}

// ---------------------------------------------------------------------------------------------
// Logout, invite acceptance
// ---------------------------------------------------------------------------------------------

export async function logout(db: Db, req: AuthRequest, principal: StaffPrincipal): Promise<void> {
  await db.transaction(async (tx) => {
    await revokeSession(tx, principal.sessionId, req.now);
    await writeAudit(tx, {
      actor: { type: 'staff', id: principal.userId },
      action: 'auth.staff.logout',
      entityType: 'staff_user',
      entityId: principal.userId,
      request: req,
    });
  });
}

export type InviteResult = { ok: true } | { ok: false; reason: 'invalid_token' | PasswordProblem };

/**
 * Sets the first password for an invited account (bootstrap or invite). It does not sign in:
 * the next login forces TOTP enrolment, and an account without TOTP has no admin access.
 */
export async function acceptInvite(
  db: Db,
  req: AuthRequest,
  input: { token: string; newPassword: string },
): Promise<InviteResult> {
  await limitIp(db, req, 'invite');
  const tokenHash = sha256(input.token);
  const valid = and(
    eq(authTokens.tokenHash, tokenHash),
    eq(authTokens.purpose, 'staff_invite'),
    isNull(authTokens.usedAt),
    gt(authTokens.expiresAt, req.now),
  );
  const [found] = await db
    .select({
      userId: authTokens.staffUserId,
      email: staffUsers.email,
      fullName: staffUsers.fullName,
    })
    .from(authTokens)
    .innerJoin(staffUsers, eq(staffUsers.id, authTokens.staffUserId))
    .where(and(valid, eq(staffUsers.status, 'invited')));
  if (!found?.userId) return { ok: false, reason: 'invalid_token' };
  const problem = checkNewPassword(input.newPassword, {
    email: found.email,
    fullName: found.fullName,
  });
  if (problem !== null) return { ok: false, reason: problem };

  const passwordHash = await hashPassword(input.newPassword);
  const userId = found.userId;
  const accepted = await db.transaction(async (tx) => {
    const claimed = await tx
      .update(authTokens)
      .set({ usedAt: req.now })
      .where(valid)
      .returning({ id: authTokens.id });
    if (claimed.length === 0) return false;
    const activated = await tx
      .update(staffUsers)
      .set({ passwordHash, status: 'active' })
      .where(and(eq(staffUsers.id, userId), eq(staffUsers.status, 'invited')))
      .returning({ id: staffUsers.id });
    if (activated.length === 0) return false;
    await writeAudit(tx, {
      actor: { type: 'staff', id: userId },
      action: 'auth.staff.invite.accepted',
      entityType: 'staff_user',
      entityId: userId,
      request: req,
    });
    return true;
  });
  return accepted ? { ok: true } : { ok: false, reason: 'invalid_token' };
}

/** Role lookup used by tooling and tests. */
export async function ownerRoleId(db: Db): Promise<string | null> {
  const [row] = await db
    .select({ id: staffRoles.id })
    .from(staffRoles)
    .where(eq(staffRoles.isOwner, true));
  return row?.id ?? null;
}
