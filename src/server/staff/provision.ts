import 'server-only';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { authTokens, staffRecoveryCodes, staffRoles, staffSessions, staffUsers } from '@/db/schema';
import { writeAudit } from '../audit';
import type { Db } from '../context';
import { clear } from '../ratelimit';
import { INVITE_TTL_MS, RESET_TTL_MS } from './constants';
import { INVITE_PAGE, RESET_PAGE } from './mail';
import {
  emailLockId,
  generateOperatorResetToken,
  generateToken,
  normalizeEmail,
  sha256,
  STAFF_RESET_PURPOSES,
} from './tokens';

/** Raised for operator mistakes; the CLI prints `message` (it never contains secrets). */
export class ProvisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProvisionError';
  }
}

export interface BootstrapResult {
  staffUserId: string;
  /** Raw one-time invite token. Printed to the terminal by the CLI only; never logged. */
  inviteToken: string;
  inviteUrl: string;
  expiresAt: Date;
}

/** Path of the invite page; the token travels in the fragment (ADR-019 AR-8). */
export const INVITE_PAGE_PATH = INVITE_PAGE;

/**
 * `staff:bootstrap` (ADR-018): creates the first Owner as `invited` with a 72 h invite token.
 * Refuses when an active Owner exists. Running it again for the same email before acceptance
 * invalidates the earlier unused invite. Audited as `system` with `via: 'cli'`.
 */
export async function bootstrapOwner(
  db: Db,
  input: { email: string; fullName?: string; adminOrigin: string; now: Date },
): Promise<BootstrapResult> {
  const email = normalizeEmail(input.email);
  const token = generateToken();
  const expiresAt = new Date(input.now.getTime() + INVITE_TTL_MS);

  const staffUserId = await db.transaction(async (tx) => {
    const [role] = await tx
      .select({ id: staffRoles.id })
      .from(staffRoles)
      .where(eq(staffRoles.isOwner, true))
      // Serialises concurrent bootstraps on the single Owner role row.
      .for('update');
    if (!role) throw new ProvisionError('The Owner role is missing. Run db:migrate first.');

    const owners = await tx
      .select({ id: staffUsers.id, email: staffUsers.email, status: staffUsers.status })
      .from(staffUsers)
      .where(eq(staffUsers.roleId, role.id));
    if (owners.some((o) => o.status === 'active')) {
      throw new ProvisionError('An active Owner already exists. Use staff:recover instead.');
    }
    const pending = owners.filter((o) => o.status === 'invited');
    if (pending.some((o) => normalizeEmail(o.email) !== email)) {
      throw new ProvisionError('A pending Owner invite exists for another email address.');
    }

    let userId = pending[0]?.id;
    if (userId === undefined) {
      const [created] = await tx
        .insert(staffUsers)
        .values({
          email,
          fullName: (input.fullName ?? 'Owner').trim().slice(0, 120) || 'Owner',
          roleId: role.id,
          status: 'invited',
        })
        .returning({ id: staffUsers.id });
      if (!created) throw new Error('staff insert returned no row');
      userId = created.id;
    } else {
      // Earlier unused invites stop working.
      await tx
        .update(authTokens)
        .set({ usedAt: input.now })
        .where(
          and(
            eq(authTokens.staffUserId, userId),
            eq(authTokens.purpose, 'staff_invite'),
            isNull(authTokens.usedAt),
          ),
        );
    }
    await tx.insert(authTokens).values({
      purpose: 'staff_invite',
      tokenHash: sha256(token),
      staffUserId: userId,
      createdAt: input.now,
      expiresAt,
    });
    await writeAudit(tx, {
      actor: { type: 'system' },
      action: 'auth.staff.bootstrap',
      entityType: 'staff_user',
      entityId: userId,
      metadata: { via: 'cli' },
    });
    return userId;
  });

  return {
    staffUserId,
    inviteToken: token,
    inviteUrl: `${input.adminOrigin.replace(/\/+$/, '')}${INVITE_PAGE_PATH}#t=${token}`,
    expiresAt,
  };
}

export interface RecoverResult {
  staffUserId: string;
  sessionsRevoked: number;
  recoveryCodesDeleted: number;
  /** Set only with `issueResetLink`: printed to the terminal by the CLI only; never logged. */
  resetLink?: { url: string; expiresAt: Date };
}

/**
 * `staff:recover` (ADR-018): break-glass for one staff user. Clears TOTP and recovery codes,
 * revokes every session and removes the email lock; the next login forces TOTP enrolment.
 * Audited as `system` with `via: 'cli'`. It does not touch the password. With `issueResetLink`
 * (an active account only) it also creates a one-time operator reset link (1 h, purpose `operator_password_reset`, `OP-` token, the
 * only reset token that works without a second factor; earlier unused reset tokens stop working),
 * for the lost password + lost 2FA case, including the sole Owner.
 */
export async function recoverStaff(
  db: Db,
  input: { email: string; now: Date; issueResetLink?: { adminOrigin: string } },
): Promise<RecoverResult> {
  const email = normalizeEmail(input.email);
  return db.transaction(async (tx) => {
    const [user] = await tx
      .select({ id: staffUsers.id, status: staffUsers.status })
      .from(staffUsers)
      .where(eq(staffUsers.email, email));
    if (!user) throw new ProvisionError('No staff user has this email address.');
    if (input.issueResetLink && user.status !== 'active') {
      throw new ProvisionError('A reset link can only be issued for an active account.');
    }

    await tx
      .update(staffUsers)
      .set({
        totpSecretEnc: null,
        totpKeyId: null,
        totpEnabledAt: null,
        totpLastUsedStep: null,
      })
      .where(eq(staffUsers.id, user.id));
    const codes = await tx
      .delete(staffRecoveryCodes)
      .where(eq(staffRecoveryCodes.staffUserId, user.id))
      .returning({ id: staffRecoveryCodes.id });
    const revoked = await tx
      .update(staffSessions)
      .set({ revokedAt: input.now })
      .where(and(eq(staffSessions.staffUserId, user.id), isNull(staffSessions.revokedAt)))
      .returning({ id: staffSessions.id });
    const id = emailLockId(email);
    await clear(tx, `login-lock:staff:${id}`);
    await clear(tx, `login-fail:staff:${id}`);
    let resetLink: RecoverResult['resetLink'];
    if (input.issueResetLink) {
      const token = generateOperatorResetToken();
      const expiresAt = new Date(input.now.getTime() + RESET_TTL_MS);
      await tx
        .update(authTokens)
        .set({ usedAt: input.now })
        .where(
          and(
            eq(authTokens.staffUserId, user.id),
            inArray(authTokens.purpose, [...STAFF_RESET_PURPOSES]),
            isNull(authTokens.usedAt),
          ),
        );
      await tx.insert(authTokens).values({
        purpose: 'operator_password_reset',
        tokenHash: sha256(token),
        staffUserId: user.id,
        createdAt: input.now,
        expiresAt,
      });
      resetLink = {
        url: `${input.issueResetLink.adminOrigin.replace(/\/+$/, '')}${RESET_PAGE}#t=${token}`,
        expiresAt,
      };
    }
    await writeAudit(tx, {
      actor: { type: 'system' },
      action: 'auth.staff.recover',
      entityType: 'staff_user',
      entityId: user.id,
      metadata: {
        via: 'cli',
        reset: ['totp', 'recovery_codes', 'sessions', 'lock'],
        ...(resetLink ? { resetLinkIssued: true } : {}),
      },
    });
    return {
      staffUserId: user.id,
      sessionsRevoked: revoked.length,
      recoveryCodesDeleted: codes.length,
      ...(resetLink ? { resetLink } : {}),
    };
  });
}
