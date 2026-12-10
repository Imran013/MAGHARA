import 'server-only';
import { and, desc, eq, ilike, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { authTokens, staffRecoveryCodes, staffRoles, staffUsers } from '@/db/schema';
import {
  DEFAULT_ADMIN_PAGE,
  type Page,
  type StaffInviteBody,
  type StaffListQuery,
  type StaffPatchBody,
  type StaffUserDto,
} from '@/contracts/staff-admin';
import { writeAudit } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { runIdempotent } from '../idempotency';
import type { Mailer } from '../mail';
import { clear } from '../ratelimit';
import { AppError, escapeLike, isUniqueViolation, signCursor, verifyCursor } from '../shared';
import { INVITE_TTL_MS } from './constants';
import { inviteMail } from './mail';
import { assertWithinActor, loadRoleFacts } from './roles';
import { lockKeys, type AuthRequest } from './service';
import { revokeAllSessions } from './sessions';
import { emailPseudonym, generateToken, normalizeEmail, sha256 } from './tokens';

export interface ManageDeps {
  readonly mailer: Mailer;
  readonly adminOrigin: string;
  /** `CURSOR_SECRET` bytes for signed cursors. */
  readonly cursorKey: Uint8Array;
  /** `LOG_HMAC_KEY` bytes: pseudonymises emails in audit metadata. */
  readonly hmacKey?: Uint8Array | undefined;
}

const iso = (d: Date) => d.toISOString();
type Status = StaffUserDto['status'];

const columns = {
  id: staffUsers.id,
  email: staffUsers.email,
  fullName: staffUsers.fullName,
  status: staffUsers.status,
  roleId: staffUsers.roleId,
  roleName: staffRoles.name,
  roleIsOwner: staffRoles.isOwner,
  totpEnabledAt: staffUsers.totpEnabledAt,
  lastLoginAt: staffUsers.lastLoginAt,
  invitedByStaffId: staffUsers.invitedByStaffId,
  version: staffUsers.version,
  createdAt: staffUsers.createdAt,
  updatedAt: staffUsers.updatedAt,
  // Full microsecond precision for cursors (a JS Date keeps milliseconds only).
  createdAtText: sql<string>`${staffUsers.createdAt}::text`,
};

const base = (db: Db) =>
  db.select(columns).from(staffUsers).innerJoin(staffRoles, eq(staffRoles.id, staffUsers.roleId));

type Row = Awaited<ReturnType<typeof base>>[number];

function toDto(r: Row): StaffUserDto {
  return {
    id: r.id,
    email: r.email,
    fullName: r.fullName,
    status: r.status as Status,
    role: { id: r.roleId, name: r.roleName, isOwner: r.roleIsOwner },
    totpEnabled: r.totpEnabledAt !== null,
    lastLoginAt: r.lastLoginAt ? iso(r.lastLoginAt) : null,
    invitedByStaffId: r.invitedByStaffId,
    version: r.version,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
}

export async function getStaff(db: Db, id: string): Promise<StaffUserDto | null> {
  const [row] = await base(db).where(eq(staffUsers.id, id));
  return row ? toDto(row) : null;
}

export async function listStaff(
  db: Db,
  cursorKey: Uint8Array,
  query: StaffListQuery,
): Promise<Page<StaffUserDto>> {
  const limit = query.limit ?? DEFAULT_ADMIN_PAGE;
  const scope = `staff-list:${query.status ?? ''}:${query.roleId ?? ''}:${JSON.stringify(query.q ?? null)}`;
  const conds: ReturnType<typeof sql>[] = [];
  if (query.q) {
    const pattern = `%${escapeLike(query.q)}%`;
    const match = or(ilike(staffUsers.fullName, pattern), ilike(staffUsers.email, pattern));
    if (match) conds.push(match);
  }
  if (query.status) conds.push(eq(staffUsers.status, query.status));
  if (query.roleId) conds.push(eq(staffUsers.roleId, query.roleId));
  if (query.cursor !== undefined) {
    const v = verifyCursor(cursorKey, scope, query.cursor);
    const [ts, id] = v ?? [];
    if (ts === undefined || id === undefined || v?.length !== 2) {
      throw new AppError('validation', 'Request validation failed.', [
        { pointer: '/query/cursor', code: 'invalid_cursor', message: 'Kursor düzgün deyil.' },
      ]);
    }
    conds.push(
      sql`(${staffUsers.createdAt}, ${staffUsers.id}) < (${ts}::timestamptz, ${id}::uuid)`,
    );
  }
  const rows = await base(db)
    .where(and(...conds))
    .orderBy(desc(staffUsers.createdAt), desc(staffUsers.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map(toDto),
    nextCursor:
      rows.length > limit && last
        ? signCursor(cursorKey, scope, [last.createdAtText, last.id])
        : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Guards
// ---------------------------------------------------------------------------------------------

const selfForbidden = (what: string) =>
  new AppError('forbidden', `You cannot ${what} your own account.`, [
    {
      pointer: '/params/id',
      code: 'self_protection',
      message: 'Öz hesabınız üzərində bu əməliyyat qadağandır.',
    },
  ]);

interface TargetRow {
  id: string;
  email: string;
  fullName: string;
  status: string;
  roleId: string;
  version: number;
  totpEnabledAt: Date | null;
}

/** Locks the target row; 404 when it does not exist. */
async function lockTarget(tx: Db, id: string): Promise<TargetRow> {
  const [row] = await tx
    .select({
      id: staffUsers.id,
      email: staffUsers.email,
      fullName: staffUsers.fullName,
      status: staffUsers.status,
      roleId: staffUsers.roleId,
      version: staffUsers.version,
      totpEnabledAt: staffUsers.totpEnabledAt,
    })
    .from(staffUsers)
    .where(eq(staffUsers.id, id))
    .for('update');
  if (!row) throw new AppError('not-found', 'Not found.');
  return row;
}

/**
 * EX-03 / SEC-45: refuses an action (disable, demote, reset 2FA) that would leave no other active
 * Owner with TOTP enrolled. It only bites when the target is itself an active Owner with TOTP, so
 * a system that already has none (bootstrap, CLI recovery) is never made unfixable by it.
 * The Owner role row is locked first (same lock the DB last-Owner trigger takes), so two
 * concurrent removals of different Owners serialise and the second one sees the first commit.
 */
async function assertOwnerWithTotpRemains(tx: Db, target: TargetRow): Promise<void> {
  if (target.status !== 'active' || target.totpEnabledAt === null) return;
  const [role] = await tx
    .select({ isOwner: staffRoles.isOwner })
    .from(staffRoles)
    .where(eq(staffRoles.id, target.roleId));
  if (!role?.isOwner) return;
  await tx
    .select({ id: staffRoles.id })
    .from(staffRoles)
    .where(eq(staffRoles.isOwner, true))
    .for('no key update');
  const [other] = await tx
    .select({ id: staffUsers.id })
    .from(staffUsers)
    .innerJoin(staffRoles, eq(staffRoles.id, staffUsers.roleId))
    .where(
      and(
        eq(staffRoles.isOwner, true),
        eq(staffUsers.status, 'active'),
        isNotNull(staffUsers.totpEnabledAt),
        ne(staffUsers.id, target.id),
      ),
    )
    .limit(1);
  if (!other) {
    throw new AppError('conflict', 'At least one active Owner with two-factor must remain.', [
      {
        pointer: '/params/id',
        code: 'last_owner_with_totp',
        message: 'Ən azı bir aktiv, iki mərhələli doğrulaması olan Owner qalmalıdır.',
      },
    ]);
  }
}

/** The actor may manage a staff user only if that user's role is within the actor's own permissions. */
async function assertMayManage(tx: Db, actor: StaffPrincipal, target: TargetRow): Promise<void> {
  const role = await loadRoleFacts(tx, target.roleId);
  if (!role) throw new AppError('not-found', 'Not found.');
  assertWithinActor(actor, role, '/params/id');
}

/** Role assignment (invite, role change): the role must exist and be within the actor's permissions. */
async function assertMayAssign(tx: Db, actor: StaffPrincipal, roleId: string): Promise<void> {
  const role = await loadRoleFacts(tx, roleId);
  if (!role) {
    throw new AppError('validation', 'Request validation failed.', [
      { pointer: '/body/roleId', code: 'unknown_role', message: 'Rol tapılmadı.' },
    ]);
  }
  assertWithinActor(actor, role, '/body/roleId');
}

const wrongState = (detail: string) => new AppError('invalid-state-transition', detail);

const emailMeta = (email: string, deps: Pick<ManageDeps, 'hmacKey'>) => {
  const ref = emailPseudonym(email, deps.hmacKey);
  return ref ? { emailRef: ref } : {};
};

const audit = (
  tx: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  action: string,
  entityId: string,
  extra: {
    before?: object;
    after?: object;
    metadata?: Record<string, unknown>;
  } = {},
) =>
  writeAudit(tx, {
    actor: { type: 'staff', id: actor.userId },
    permission: 'staff.manage',
    action,
    entityType: 'staff_user',
    entityId,
    ...extra,
    request: req,
  });

// ---------------------------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------------------------

/** Replaces any unused invite of the user with a fresh 72 h token. Returns the raw token. */
async function issueInvite(tx: Db, userId: string, now: Date): Promise<string> {
  await tx
    .update(authTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(authTokens.staffUserId, userId),
        eq(authTokens.purpose, 'staff_invite'),
        isNull(authTokens.usedAt),
      ),
    );
  const token = generateToken();
  await tx.insert(authTokens).values({
    purpose: 'staff_invite',
    tokenHash: sha256(token),
    staffUserId: userId,
    createdAt: now,
    expiresAt: new Date(now.getTime() + INVITE_TTL_MS),
  });
  return token;
}

export type Delivery = 'sent' | 'failed';

/** Sent after the transaction committed; a failure is reported, never thrown (resend is available). */
async function deliverInvite(
  deps: ManageDeps,
  user: { email: string; fullName: string },
  token: string,
): Promise<Delivery> {
  try {
    await deps.mailer.send(
      inviteMail({ to: user.email, fullName: user.fullName, adminOrigin: deps.adminOrigin, token }),
    );
    return 'sent';
  } catch {
    return 'failed';
  }
}

export interface InviteOutcome {
  readonly user: StaffUserDto;
  readonly delivery: Delivery | null;
  readonly replay: boolean;
}

interface InviteStored {
  user: StaffUserDto;
}

/**
 * `POST /admin/staff/invitations` (Idempotency-Key required, 24 h replay). Creates the `invited`
 * user and a 72 h single-use token bound to that account (and so to its email), then mails the
 * link after commit. A replay returns the stored response and sends nothing.
 */
export async function inviteStaff(
  db: Db,
  deps: ManageDeps,
  req: AuthRequest,
  actor: StaffPrincipal,
  input: { body: StaffInviteBody; idempotencyKey: string },
): Promise<InviteOutcome> {
  const email = normalizeEmail(input.body.email);
  let issued: { token: string } | null = null;
  try {
    const out = await runIdempotent<InviteStored>(db, {
      scope: `staff:${actor.userId}`,
      key: input.idempotencyKey,
      endpoint: 'POST /admin/staff/invitations',
      body: { email, fullName: input.body.fullName, roleId: input.body.roleId },
      now: req.now,
      work: async (tx) => {
        await assertMayAssign(tx, actor, input.body.roleId);
        const [row] = await tx
          .insert(staffUsers)
          .values({
            email,
            fullName: input.body.fullName,
            roleId: input.body.roleId,
            status: 'invited',
            invitedByStaffId: actor.userId,
          })
          .returning({ id: staffUsers.id });
        if (!row) throw new Error('staff insert returned no row');
        const token = await issueInvite(tx, row.id, req.now);
        issued = { token };
        await audit(tx, req, actor, 'staff.user.invited', row.id, {
          after: { status: 'invited', roleId: input.body.roleId },
          metadata: emailMeta(email, deps),
        });
        const user = await getStaff(tx, row.id);
        if (!user) throw new Error('invited user vanished');
        return { status: 201, body: { user } };
      },
    });
    const user = out.body.user;
    const sent = issued as { token: string } | null;
    const delivery =
      out.replay || sent === null
        ? null
        : await deliverInvite(deps, { email, fullName: user.fullName }, sent.token);
    return { user, delivery, replay: out.replay };
  } catch (error) {
    if (isUniqueViolation(error, 'staff_users_email_uq')) {
      throw new AppError('conflict', 'A staff user with this email already exists.', [
        {
          pointer: '/body/email',
          code: 'email_taken',
          message: 'Bu e-poçt artıq istifadə olunur.',
        },
      ]);
    }
    throw error;
  }
}

export async function resendInvite(
  db: Db,
  deps: ManageDeps,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
): Promise<{ user: StaffUserDto; delivery: Delivery }> {
  const { token, target } = await db.transaction(async (tx) => {
    const target = await lockTarget(tx, id);
    if (target.status !== 'invited') throw wrongState('Only pending invitations can be resent.');
    await assertMayManage(tx, actor, target);
    const token = await issueInvite(tx, id, req.now);
    await audit(tx, req, actor, 'staff.user.invite_resent', id, {
      metadata: emailMeta(target.email, deps),
    });
    return { token, target };
  });
  const delivery = await deliverInvite(deps, target, token);
  const user = await getStaff(db, id);
  if (!user) throw new AppError('not-found', 'Not found.');
  return { user, delivery };
}

/** Revoking deletes the never-activated account; its token rows go with it (ON DELETE CASCADE). */
export async function revokeInvite(
  db: Db,
  deps: ManageDeps,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const target = await lockTarget(tx, id);
    if (target.status !== 'invited') throw wrongState('Only pending invitations can be revoked.');
    await assertMayManage(tx, actor, target);
    await tx.delete(staffUsers).where(and(eq(staffUsers.id, id), eq(staffUsers.status, 'invited')));
    await audit(tx, req, actor, 'staff.user.invite_revoked', id, {
      before: { status: 'invited', roleId: target.roleId },
      metadata: emailMeta(target.email, deps),
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Account state
// ---------------------------------------------------------------------------------------------

type Simple = { db: Db; req: AuthRequest; actor: StaffPrincipal; id: string };

async function finish(db: Db, id: string): Promise<StaffUserDto> {
  const user = await getStaff(db, id);
  if (!user) throw new AppError('not-found', 'Not found.');
  return user;
}

/** Disables an active account and revokes all its sessions in the same transaction (S1.3). */
export async function disableStaff({ db, req, actor, id }: Simple): Promise<StaffUserDto> {
  if (id === actor.userId) throw selfForbidden('disable');
  await db.transaction(async (tx) => {
    const target = await lockTarget(tx, id);
    if (target.status !== 'active') throw wrongState('Only active accounts can be disabled.');
    await assertMayManage(tx, actor, target);
    await assertOwnerWithTotpRemains(tx, target);
    await tx.update(staffUsers).set({ status: 'disabled' }).where(eq(staffUsers.id, id));
    await revokeAllSessions(tx, id, req.now);
    await audit(tx, req, actor, 'staff.user.disabled', id, {
      before: { status: 'active' },
      after: { status: 'disabled' },
    });
    // The deferred last-Owner trigger runs at COMMIT; a violation surfaces as 409 (define-route).
  });
  return finish(db, id);
}

export async function enableStaff({ db, req, actor, id }: Simple): Promise<StaffUserDto> {
  await db.transaction(async (tx) => {
    const target = await lockTarget(tx, id);
    if (target.status !== 'disabled') throw wrongState('Only disabled accounts can be re-enabled.');
    await assertMayManage(tx, actor, target);
    await tx.update(staffUsers).set({ status: 'active' }).where(eq(staffUsers.id, id));
    await audit(tx, req, actor, 'staff.user.enabled', id, {
      before: { status: 'disabled' },
      after: { status: 'active' },
    });
  });
  return finish(db, id);
}

/** Early unlock of a locked-out account (SEC-38): clears the failure counter and the lock. */
export async function unlockStaff({ db, req, actor, id }: Simple): Promise<void> {
  await db.transaction(async (tx) => {
    const target = await lockTarget(tx, id);
    await assertMayManage(tx, actor, target);
    const keys = lockKeys(target.email);
    await clear(tx, keys.lock);
    await clear(tx, keys.fail);
    await audit(tx, req, actor, 'staff.user.unlocked', id);
  });
}

export async function revokeStaffSessions({ db, req, actor, id }: Simple): Promise<void> {
  await db.transaction(async (tx) => {
    const target = await lockTarget(tx, id);
    if (id !== actor.userId) await assertMayManage(tx, actor, target);
    await revokeAllSessions(tx, id, req.now);
    await audit(tx, req, actor, 'staff.user.sessions_revoked', id);
  });
}

/**
 * Lost 2FA (SEC-41 e): clears TOTP and recovery codes and revokes every session of the target; the
 * next sign-in forces enrolment again. Never on yourself (use another staff member or the CLI).
 */
export async function resetTwoFactor({ db, req, actor, id }: Simple): Promise<StaffUserDto> {
  if (id === actor.userId) throw selfForbidden('reset two-factor for');
  await db.transaction(async (tx) => {
    const target = await lockTarget(tx, id);
    if (target.status !== 'active')
      throw wrongState('Only active accounts have two-factor to reset.');
    await assertMayManage(tx, actor, target);
    await assertOwnerWithTotpRemains(tx, target);
    await tx
      .update(staffUsers)
      .set({ totpSecretEnc: null, totpKeyId: null, totpEnabledAt: null, totpLastUsedStep: null })
      .where(eq(staffUsers.id, id));
    await tx.delete(staffRecoveryCodes).where(eq(staffRecoveryCodes.staffUserId, id));
    await revokeAllSessions(tx, id, req.now);
    const keys = lockKeys(target.email);
    await clear(tx, keys.lock);
    await clear(tx, keys.fail);
    await audit(tx, req, actor, 'staff.user.2fa_reset', id, {
      metadata: { reset: ['totp', 'recovery_codes', 'sessions', 'lock'] },
    });
  });
  return finish(db, id);
}

/** JSON Merge Patch: `fullName` and `roleId` (assignment: escalation guard, never your own). */
export async function patchStaff(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
  patch: StaffPatchBody,
): Promise<StaffUserDto> {
  await db.transaction(async (tx) => {
    const target = await lockTarget(tx, id);
    if (target.version !== expectedVersion) {
      throw new AppError('version-mismatch', 'The staff user was changed by someone else.');
    }
    const roleChange = patch.roleId !== undefined && patch.roleId !== target.roleId;
    if (roleChange && id === actor.userId) throw selfForbidden('change the role of');
    await assertMayManage(tx, actor, target);
    if (roleChange && patch.roleId !== undefined) {
      await assertMayAssign(tx, actor, patch.roleId);
      await assertOwnerWithTotpRemains(tx, target);
    }
    await tx
      .update(staffUsers)
      .set({
        ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
        ...(roleChange && patch.roleId !== undefined ? { roleId: patch.roleId } : {}),
        updatedAt: sql`now()`,
      })
      .where(eq(staffUsers.id, id));
    await audit(tx, req, actor, roleChange ? 'staff.user.role_changed' : 'staff.user.updated', id, {
      before: { fullName: target.fullName, roleId: target.roleId },
      after: {
        fullName: patch.fullName ?? target.fullName,
        roleId: roleChange && patch.roleId !== undefined ? patch.roleId : target.roleId,
      },
    });
  });
  return finish(db, id);
}
