import 'server-only';
import { and, asc, eq, gt, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import { staffRolePermissions, staffRoles, staffSessions, staffUsers } from '@/db/schema';
import { PERMISSION_CODES } from '@/db/seed/catalog';
import type { Db, StaffPrincipal } from '../context';
import {
  MAX_STAFF_SESSIONS,
  STAFF_ABSOLUTE_MS,
  STAFF_IDLE_MS,
  STAFF_PARTIAL_MS,
  TOUCH_INTERVAL_MS,
} from './constants';
import { generateToken, ipPrefix, sha256 } from './tokens';

export interface SessionClient {
  readonly ip?: string | undefined;
  readonly userAgent?: string | undefined;
}

export interface CreatedSession {
  readonly id: string;
  /** The raw token: goes into the cookie, never into the database. */
  readonly token: string;
  readonly expiresAt: Date;
  readonly absoluteExpiresAt: Date;
  /** Cookie Max-Age: the time until the session can no longer be valid. */
  readonly maxAgeSeconds: number;
}

/**
 * Creates a session with a fresh token (pre-authentication cookie values are never adopted).
 * `partial`: password verified, second factor pending, valid for 5 minutes. Full sessions: idle
 * 30 min, absolute 12 h, at most 3 at once (the oldest is revoked, SEC-36).
 */
export async function createSession(
  db: Db,
  input: { staffUserId: string; now: Date; partial: boolean; client?: SessionClient },
): Promise<CreatedSession> {
  const { staffUserId, now, partial } = input;
  const token = generateToken();
  const expiresAt = new Date(now.getTime() + (partial ? STAFF_PARTIAL_MS : STAFF_IDLE_MS));
  const absoluteExpiresAt = partial ? expiresAt : new Date(now.getTime() + STAFF_ABSOLUTE_MS);
  if (!partial) await enforceSessionCap(db, staffUserId, now);
  const ua = input.client?.userAgent;
  const [row] = await db
    .insert(staffSessions)
    .values({
      staffUserId,
      tokenHash: sha256(token),
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      absoluteExpiresAt,
      twoFactorVerifiedAt: partial ? null : now,
      ipPrefix: ipPrefix(input.client?.ip),
      userAgentHash: ua ? sha256(ua) : null,
    })
    .returning({ id: staffSessions.id });
  if (!row) throw new Error('session insert returned no row');
  return {
    id: row.id,
    token,
    expiresAt,
    absoluteExpiresAt,
    maxAgeSeconds: Math.floor((absoluteExpiresAt.getTime() - now.getTime()) / 1000),
  };
}

/** Keeps room for one more full session: revokes the oldest beyond `MAX_STAFF_SESSIONS - 1`. */
async function enforceSessionCap(db: Db, staffUserId: string, now: Date): Promise<void> {
  const active = await db
    .select({ id: staffSessions.id })
    .from(staffSessions)
    .where(
      and(
        eq(staffSessions.staffUserId, staffUserId),
        isNull(staffSessions.revokedAt),
        isNotNull(staffSessions.twoFactorVerifiedAt),
        gt(staffSessions.expiresAt, now),
        gt(staffSessions.absoluteExpiresAt, now),
      ),
    )
    .orderBy(asc(staffSessions.createdAt), asc(staffSessions.id));
  const excess = active.length - (MAX_STAFF_SESSIONS - 1);
  if (excess > 0) {
    await db
      .update(staffSessions)
      .set({ revokedAt: now })
      .where(
        inArray(
          staffSessions.id,
          active.slice(0, excess).map((s) => s.id),
        ),
      );
  }
}

export async function revokeSession(db: Db, sessionId: string, now: Date): Promise<void> {
  await db
    .update(staffSessions)
    .set({ revokedAt: now })
    .where(and(eq(staffSessions.id, sessionId), isNull(staffSessions.revokedAt)));
}

/** Revokes the session a cookie token points to (rotation on login), if it is live. */
export async function revokeByToken(db: Db, token: string, now: Date): Promise<void> {
  await db
    .update(staffSessions)
    .set({ revokedAt: now })
    .where(and(eq(staffSessions.tokenHash, sha256(token)), isNull(staffSessions.revokedAt)));
}

/** Revokes every live session of a user (2FA reset, disable, recovery). Optionally keeps one. */
export async function revokeAllSessions(
  db: Db,
  staffUserId: string,
  now: Date,
  exceptSessionId?: string,
): Promise<void> {
  await db
    .update(staffSessions)
    .set({ revokedAt: now })
    .where(
      and(
        eq(staffSessions.staffUserId, staffUserId),
        isNull(staffSessions.revokedAt),
        ...(exceptSessionId ? [ne(staffSessions.id, exceptSessionId)] : []),
      ),
    );
}

/**
 * Resolves a cookie token to a principal, or null when the session is unknown, revoked, idle- or
 * absolute-expired, or its user is no longer active. Permissions are read from the database on
 * every call, so role changes apply on the next request (SEC-43).
 */
export async function loadPrincipal(
  db: Db,
  token: string,
  now: Date,
): Promise<StaffPrincipal | null> {
  const [row] = await db
    .select({
      session: {
        id: staffSessions.id,
        lastSeenAt: staffSessions.lastSeenAt,
        expiresAt: staffSessions.expiresAt,
        absoluteExpiresAt: staffSessions.absoluteExpiresAt,
        twoFactorVerifiedAt: staffSessions.twoFactorVerifiedAt,
        revokedAt: staffSessions.revokedAt,
      },
      user: {
        id: staffUsers.id,
        email: staffUsers.email,
        fullName: staffUsers.fullName,
        status: staffUsers.status,
        totpEnabledAt: staffUsers.totpEnabledAt,
      },
      role: { id: staffRoles.id, name: staffRoles.name, isOwner: staffRoles.isOwner },
    })
    .from(staffSessions)
    .innerJoin(staffUsers, eq(staffUsers.id, staffSessions.staffUserId))
    .innerJoin(staffRoles, eq(staffRoles.id, staffUsers.roleId))
    .where(eq(staffSessions.tokenHash, sha256(token)));
  if (!row) return null;
  const { session, user, role } = row;
  const t = now.getTime();
  if (
    session.revokedAt !== null ||
    session.expiresAt.getTime() <= t ||
    session.absoluteExpiresAt.getTime() <= t ||
    user.status !== 'active'
  ) {
    return null;
  }

  let expiresAt = session.expiresAt;
  const full = session.twoFactorVerifiedAt !== null;
  if (full && t - session.lastSeenAt.getTime() >= TOUCH_INTERVAL_MS) {
    // Sliding idle expiry, never past the absolute limit.
    expiresAt = new Date(Math.min(t + STAFF_IDLE_MS, session.absoluteExpiresAt.getTime()));
    await db
      .update(staffSessions)
      .set({ lastSeenAt: now, expiresAt })
      .where(and(eq(staffSessions.id, session.id), isNull(staffSessions.revokedAt)));
  }

  const permissions = role.isOwner
    ? new Set<string>(PERMISSION_CODES)
    : new Set<string>(
        (
          await db
            .select({ code: staffRolePermissions.permissionCode })
            .from(staffRolePermissions)
            .where(eq(staffRolePermissions.roleId, role.id))
        ).map((r) => r.code),
      );

  return {
    userId: user.id,
    sessionId: session.id,
    email: user.email,
    fullName: user.fullName,
    role,
    permissions,
    twoFactorVerifiedAt: session.twoFactorVerifiedAt,
    expiresAt,
    absoluteExpiresAt: session.absoluteExpiresAt,
    totpEnabled: user.totpEnabledAt !== null,
  };
}

/** Marks a step-up verification without rotating the token (ADR-018). */
export async function refreshTwoFactor(db: Db, sessionId: string, now: Date): Promise<void> {
  await db
    .update(staffSessions)
    .set({ twoFactorVerifiedAt: now })
    .where(
      and(
        eq(staffSessions.id, sessionId),
        isNull(staffSessions.revokedAt),
        isNotNull(staffSessions.twoFactorVerifiedAt),
      ),
    );
}
