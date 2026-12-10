import 'server-only';
import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { authTokens, staffRecoveryCodes, staffUsers } from '@/db/schema';
import type { StaffPasswordResetConfirmBody } from '@/contracts/staff-admin';
import { writeAudit } from '../audit';
import type { Db } from '../context';
import type { Mailer } from '../mail';
import { clear, hit, windowRetryAfter } from '../ratelimit';
import { AppError } from '../shared';
import { RESET_REQUEST_LIMIT, RESET_REQUEST_WINDOW_MS, RESET_TTL_MS } from './constants';
import { passwordChangedMail, resetMail } from './mail';
import { checkNewPassword, hashPassword, type PasswordProblem } from './password';
import {
  assertNotLocked,
  failClosed,
  limitIp,
  lockKeys,
  recordFailure,
  type AuthRequest,
  type StaffAuthConfig,
} from './service';
import { revokeAllSessions } from './sessions';
import {
  emailLockId,
  emailPseudonym,
  generateToken,
  isOperatorResetRow,
  normalizeEmail,
  sha256,
  STAFF_RESET_PURPOSES,
} from './tokens';
import { decryptTotpSecret, hashRecoveryCode, matchTotp } from './totp';

export interface ResetDeps {
  readonly mailer: Mailer;
  readonly adminOrigin: string;
  /** Called with the error class name when a background mail fails (never the message or address). */
  readonly onMailError?: (errorType: string) => void;
}

/** Starts a mail without waiting for it, so existing and unknown emails answer in the same time. */
function dispatch(deps: ResetDeps, message: Parameters<Mailer['send']>[0]): void {
  deps.mailer.send(message).catch((error: unknown) => {
    deps.onMailError?.(error instanceof Error ? error.name : 'NonError');
  });
}

const rateLimited = (now: Date) =>
  new AppError('rate-limited', 'Too many requests. Try again shortly.', undefined, {
    retryAfterSeconds: windowRetryAfter(now, RESET_REQUEST_WINDOW_MS),
  });

/**
 * `POST /admin/auth/password-reset`: the caller always gets the same answer. Only an `active`
 * account with TOTP enrolled gets a token (1 h, single use; earlier unused reset tokens stop
 * working) and a mail, both created in the background.
 * Rate limits count every request, existing account or not (5/hour per IP and per email).
 */
export async function requestPasswordReset(
  db: Db,
  cfg: StaffAuthConfig,
  req: AuthRequest,
  deps: ResetDeps,
  input: { email: string },
): Promise<void> {
  const email = normalizeEmail(input.email);
  const perIp = await failClosed(() =>
    hit(db, `staff-reset-req-ip:${req.ip ?? 'unknown'}`, RESET_REQUEST_WINDOW_MS, req.now),
  );
  const perEmail = await failClosed(() =>
    hit(db, `staff-reset-req-email:${emailLockId(email)}`, RESET_REQUEST_WINDOW_MS, req.now),
  );
  if (perIp > RESET_REQUEST_LIMIT || perEmail > RESET_REQUEST_LIMIT) throw rateLimited(req.now);

  const [user] = await db
    .select({
      id: staffUsers.id,
      email: staffUsers.email,
      fullName: staffUsers.fullName,
      status: staffUsers.status,
      totpEnabledAt: staffUsers.totpEnabledAt,
    })
    .from(staffUsers)
    .where(eq(staffUsers.email, email));
  // SEC-41 d: self-service reset never completes on the email token alone, so an account without
  // enrolled TOTP gets no token and no mail (same 202). Operators use `staff:recover --issue-reset-link`.
  if (user?.status !== 'active' || user.totpEnabledAt === null) return;

  // Timing (SEC-29): the token transaction and the mail run in the background, so the caller waits
  // for the same work whether or not the account exists. A failure reports the error class only.
  void issueResetToken(db, cfg, req, deps, user, email).catch((error: unknown) => {
    deps.onMailError?.(error instanceof Error ? error.name : 'NonError');
  });
}

async function issueResetToken(
  db: Db,
  cfg: StaffAuthConfig,
  req: AuthRequest,
  deps: ResetDeps,
  user: { id: string; email: string; fullName: string },
  email: string,
): Promise<void> {
  const token = generateToken();
  await db.transaction(async (tx) => {
    await tx
      .update(authTokens)
      .set({ usedAt: req.now })
      .where(
        and(
          eq(authTokens.staffUserId, user.id),
          eq(authTokens.purpose, 'password_reset'),
          isNull(authTokens.usedAt),
        ),
      );
    await tx.insert(authTokens).values({
      purpose: 'password_reset',
      tokenHash: sha256(token),
      staffUserId: user.id,
      createdAt: req.now,
      expiresAt: new Date(req.now.getTime() + RESET_TTL_MS),
    });
    const ref = emailPseudonym(email, cfg.hmacKey);
    await writeAudit(tx, {
      actor: { type: 'staff', id: user.id },
      action: 'auth.staff.password_reset.requested',
      entityType: 'staff_user',
      entityId: user.id,
      ...(ref ? { metadata: { emailRef: ref } } : {}),
      request: req,
    });
  });
  dispatch(
    deps,
    resetMail({ to: user.email, fullName: user.fullName, adminOrigin: deps.adminOrigin, token }),
  );
}

export type ResetResult =
  | { ok: true }
  | {
      ok: false;
      reason: 'invalid_token' | 'second_factor_required' | 'invalid_code' | PasswordProblem;
    };

/** Thrown inside the transaction to undo the second-factor claim when the token claim loses a race. */
class Abort extends Error {}

/**
 * `POST /admin/auth/password-reset/confirm` (SEC-29, SEC-41 d): the mail token AND a valid TOTP or
 * recovery code; an account without enrolled TOTP is refused (`invalid_token`, token untouched).
 * The one exception is an operator-issued link (`staff:recover --issue-reset-link`, prefix
 * `OP-`, or stored as `operator_password_reset`), which needs no factor because the operator already holds database access.
 * Wrong codes count toward the email lock like login.
 * On success, in one transaction: token consumed, password replaced, every session revoked, lock
 * cleared, audit written. It does not sign in; a notification mail follows the commit.
 */
export async function confirmPasswordReset(
  db: Db,
  cfg: StaffAuthConfig,
  req: AuthRequest,
  deps: ResetDeps,
  input: StaffPasswordResetConfirmBody,
): Promise<ResetResult> {
  await limitIp(db, req, 'reset');
  const tokenHash = sha256(input.token);
  const valid = and(
    eq(authTokens.tokenHash, tokenHash),
    inArray(authTokens.purpose, [...STAFF_RESET_PURPOSES]),
    isNull(authTokens.usedAt),
    gt(authTokens.expiresAt, req.now),
  );
  const [found] = await db
    .select({
      purpose: authTokens.purpose,
      userId: staffUsers.id,
      email: staffUsers.email,
      fullName: staffUsers.fullName,
      secret: staffUsers.totpSecretEnc,
      keyId: staffUsers.totpKeyId,
      totpEnabledAt: staffUsers.totpEnabledAt,
    })
    .from(authTokens)
    .innerJoin(staffUsers, eq(staffUsers.id, authTokens.staffUserId))
    .where(and(valid, eq(staffUsers.status, 'active')));
  if (!found) return { ok: false, reason: 'invalid_token' };
  await assertNotLocked(db, found.email, req.now);

  const problem = checkNewPassword(input.newPassword, {
    email: found.email,
    fullName: found.fullName,
  });
  if (problem !== null) return { ok: false, reason: problem };

  const operator = isOperatorResetRow(found.purpose, input.token);
  const enrolled = found.totpEnabledAt !== null;
  // A mailed token alone must never reset a password (mailbox takeover, SEC-41 d).
  if (!enrolled && !operator) return { ok: false, reason: 'invalid_token' };
  const factor =
    input.totpCode !== undefined
      ? ({ kind: 'totp', code: input.totpCode } as const)
      : input.recoveryCode !== undefined
        ? ({ kind: 'recovery', code: input.recoveryCode } as const)
        : null;
  if (enrolled && !operator && factor === null) {
    return { ok: false, reason: 'second_factor_required' };
  }

  const failed = async (action: string): Promise<ResetResult> => {
    await db.transaction((tx) =>
      recordFailure(tx, cfg, req, { email: found.email, action, userId: found.userId }),
    );
    return { ok: false, reason: 'invalid_code' };
  };

  let step: number | null = null;
  if (enrolled && factor?.kind === 'totp') {
    const secret =
      found.secret && found.keyId !== null
        ? decryptTotpSecret(found.secret, found.userId, found.keyId, cfg.totp)
        : null;
    step = secret === null ? null : matchTotp(secret, factor.code, req.now);
    if (step === null) return failed('auth.staff.totp.failed');
  }

  const passwordHash = await hashPassword(input.newPassword);
  const userId = found.userId;
  try {
    const outcome = await db.transaction(async (tx) => {
      if (enrolled && factor?.kind === 'recovery') {
        const used = await tx
          .update(staffRecoveryCodes)
          .set({ usedAt: req.now })
          .where(
            and(
              eq(staffRecoveryCodes.staffUserId, userId),
              eq(staffRecoveryCodes.codeHash, hashRecoveryCode(factor.code)),
              isNull(staffRecoveryCodes.usedAt),
            ),
          )
          .returning({ id: staffRecoveryCodes.id });
        if (used.length === 0) return 'recovery_failed' as const;
      }
      if (step !== null) {
        // Replay guard: the step must be newer than the last accepted one, claimed atomically.
        const claimed = await tx
          .update(staffUsers)
          .set({ totpLastUsedStep: step })
          .where(
            and(
              eq(staffUsers.id, userId),
              sql`(${staffUsers.totpLastUsedStep} IS NULL OR ${staffUsers.totpLastUsedStep} < ${step})`,
            ),
          )
          .returning({ id: staffUsers.id });
        if (claimed.length === 0) return 'totp_failed' as const;
      }
      const token = await tx
        .update(authTokens)
        .set({ usedAt: req.now })
        .where(valid)
        .returning({ id: authTokens.id });
      if (token.length === 0) throw new Abort('token already used');
      const updated = await tx
        .update(staffUsers)
        .set({ passwordHash })
        .where(and(eq(staffUsers.id, userId), eq(staffUsers.status, 'active')))
        .returning({ id: staffUsers.id });
      if (updated.length === 0) throw new Abort('account no longer active');
      await tx
        .update(authTokens)
        .set({ usedAt: req.now })
        .where(
          and(
            eq(authTokens.staffUserId, userId),
            inArray(authTokens.purpose, [...STAFF_RESET_PURPOSES]),
            isNull(authTokens.usedAt),
          ),
        );
      await revokeAllSessions(tx, userId, req.now);
      const keys = lockKeys(found.email);
      await clear(tx, keys.lock);
      await clear(tx, keys.fail);
      const via = operator ? 'cli' : (factor?.kind ?? 'none');
      await writeAudit(tx, {
        actor: { type: 'staff', id: userId },
        action: 'auth.staff.password_reset.completed',
        entityType: 'staff_user',
        entityId: userId,
        metadata: { via },
        request: req,
      });
      if (enrolled && factor?.kind === 'recovery') {
        await writeAudit(tx, {
          actor: { type: 'staff', id: userId },
          action: 'auth.staff.recovery_code.used',
          entityType: 'staff_user',
          entityId: userId,
          request: req,
        });
      }
      return 'done' as const;
    });
    if (outcome === 'recovery_failed') return failed('auth.staff.recovery_code.failed');
    if (outcome === 'totp_failed') return failed('auth.staff.totp.failed');
  } catch (error) {
    if (error instanceof Abort) return { ok: false, reason: 'invalid_token' };
    throw error;
  }
  dispatch(deps, passwordChangedMail({ to: found.email, fullName: found.fullName }));
  return { ok: true };
}
