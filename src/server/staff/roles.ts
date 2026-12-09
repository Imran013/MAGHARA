import 'server-only';
import { count, eq, inArray, sql } from 'drizzle-orm';
import { staffRolePermissions, staffRoles, staffUsers } from '@/db/schema';
import { PERMISSION_CATALOG, PERMISSION_CODES } from '@/db/seed/catalog';
import type { RoleCreateBody, RoleDto, RolePatchBody } from '@/contracts/staff-admin';
import { pickAllowed, writeAudit } from '../audit';
import type { Db, StaffPrincipal } from '../context';
import { AppError, isUniqueViolation } from '../shared';
import type { AuthRequest } from './service';

const CODE_SET: ReadonlySet<string> = new Set(PERMISSION_CODES);

export function listPermissions(): { code: string; description: string }[] {
  return PERMISSION_CATALOG.map(([code, description]) => ({ code, description }));
}

/** Unknown codes are a validation error; duplicates collapse. Returns the sorted unique set. */
export function normalizePermissions(codes: readonly string[]): string[] {
  const errors = codes.flatMap((code, i) =>
    CODE_SET.has(code)
      ? []
      : [
          {
            pointer: `/body/permissions/${i}`,
            code: 'unknown_permission',
            message: 'Naməlum icazə.',
          },
        ],
  );
  if (errors.length > 0) throw new AppError('validation', 'Request validation failed.', errors);
  return [...new Set(codes)].sort();
}

export interface RoleFacts {
  readonly id: string;
  readonly name: string;
  readonly isOwner: boolean;
  readonly isSystem: boolean;
  /** Effective permissions: the whole catalog for Owner (resolved in code). */
  readonly permissions: ReadonlySet<string>;
}

/** Role with its effective permission set, or null. `lock` takes a row lock (inside a transaction). */
export async function loadRoleFacts(db: Db, id: string, lock = false): Promise<RoleFacts | null> {
  const q = db
    .select({
      id: staffRoles.id,
      name: staffRoles.name,
      isOwner: staffRoles.isOwner,
      isSystem: staffRoles.isSystem,
    })
    .from(staffRoles)
    .where(eq(staffRoles.id, id));
  const [role] = lock ? await q.for('update') : await q;
  if (!role) return null;
  const permissions = role.isOwner
    ? new Set<string>(PERMISSION_CODES)
    : new Set(
        (
          await db
            .select({ code: staffRolePermissions.permissionCode })
            .from(staffRolePermissions)
            .where(eq(staffRolePermissions.roleId, id))
        ).map((r) => r.code),
      );
  return { ...role, permissions };
}

/** SEC-45: the actor may only touch roles whose permissions are a subset of their own. */
export function assertWithinActor(actor: StaffPrincipal, role: RoleFacts, pointer: string): void {
  const missing = [...role.permissions].filter((p) => !actor.permissions.has(p));
  if (role.isOwner ? !actor.role.isOwner : missing.length > 0) {
    throw new AppError('forbidden', 'You cannot grant or change permissions you do not hold.', [
      { pointer, code: 'escalation', message: 'Bu rolu idarə etmək üçün səlahiyyətiniz çatmır.' },
    ]);
  }
}

const iso = (d: Date) => d.toISOString();

async function buildDtos(db: Db, ids?: readonly string[]): Promise<RoleDto[]> {
  const roles = await (
    ids
      ? db
          .select()
          .from(staffRoles)
          .where(inArray(staffRoles.id, [...ids]))
      : db.select().from(staffRoles)
  ).then((rows) => rows.sort((a, b) => a.name.localeCompare(b.name)));
  const grants = await db.select().from(staffRolePermissions);
  const counts = await db
    .select({ roleId: staffUsers.roleId, n: count() })
    .from(staffUsers)
    .groupBy(staffUsers.roleId);
  return roles.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    isSystem: r.isSystem,
    isOwner: r.isOwner,
    permissions: r.isOwner
      ? [...PERMISSION_CODES].sort()
      : grants
          .filter((g) => g.roleId === r.id)
          .map((g) => g.permissionCode)
          .sort(),
    userCount: counts.find((c) => c.roleId === r.id)?.n ?? 0,
    version: r.version,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  }));
}

export const listRoles = (db: Db): Promise<RoleDto[]> => buildDtos(db);

export async function getRole(db: Db, id: string): Promise<RoleDto | null> {
  return (await buildDtos(db, [id]))[0] ?? null;
}

const snapshot = (name: string, description: string | null, permissions: readonly string[]) => ({
  name,
  description,
  permissions: [...permissions],
});

const nameTaken = () =>
  new AppError('conflict', 'A role with this name already exists.', [
    { pointer: '/body/name', code: 'name_taken', message: 'Bu adla rol artıq mövcuddur.' },
  ]);

export async function createRole(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  body: RoleCreateBody,
): Promise<RoleDto> {
  const permissions = normalizePermissions(body.permissions);
  const missing = permissions.filter((p) => !actor.permissions.has(p));
  if (missing.length > 0) {
    throw new AppError('forbidden', 'You cannot grant permissions you do not hold.', [
      {
        pointer: '/body/permissions',
        code: 'escalation',
        message: 'Özünüzdə olmayan icazəni verə bilməzsiniz.',
      },
    ]);
  }
  try {
    const id = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(staffRoles)
        .values({ name: body.name, description: body.description ?? null })
        .returning({ id: staffRoles.id });
      if (!row) throw new Error('role insert returned no row');
      if (permissions.length > 0) {
        await tx
          .insert(staffRolePermissions)
          .values(permissions.map((permissionCode) => ({ roleId: row.id, permissionCode })));
      }
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'staff.manage',
        action: 'staff.role.created',
        entityType: 'staff_role',
        entityId: row.id,
        after: snapshot(body.name, body.description ?? null, permissions),
        request: req,
      });
      return row.id;
    });
    const dto = await getRole(db, id);
    if (!dto) throw new Error('created role vanished');
    return dto;
  } catch (error) {
    if (isUniqueViolation(error, 'staff_roles_name_uq')) throw nameTaken();
    throw error;
  }
}

const immutable = () => new AppError('conflict', 'The Owner role cannot be changed.');

export async function updateRole(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
  patch: RolePatchBody,
): Promise<RoleDto> {
  const wanted =
    patch.permissions === undefined ? undefined : normalizePermissions(patch.permissions);
  try {
    await db.transaction(async (tx) => {
      const facts = await loadRoleFacts(tx, id, true);
      if (!facts) throw new AppError('not-found', 'Not found.');
      if (facts.isOwner) throw immutable();
      const [row] = await tx.select().from(staffRoles).where(eq(staffRoles.id, id));
      if (!row) throw new AppError('not-found', 'Not found.');
      if (row.version !== expectedVersion) {
        throw new AppError('version-mismatch', 'The role was changed by someone else.');
      }
      if (facts.isSystem && patch.name !== undefined && patch.name !== row.name) {
        throw new AppError('conflict', 'System roles cannot be renamed.');
      }
      // Both the current and the resulting set must be within the actor's own permissions.
      assertWithinActor(actor, facts, '/params/id');
      if (wanted) {
        const over = wanted.filter((p) => !actor.permissions.has(p));
        if (over.length > 0) {
          throw new AppError('forbidden', 'You cannot grant permissions you do not hold.', [
            {
              pointer: '/body/permissions',
              code: 'escalation',
              message: 'Özünüzdə olmayan icazəni verə bilməzsiniz.',
            },
          ]);
        }
      }
      const before = snapshot(row.name, row.description, [...facts.permissions].sort());
      const name = patch.name ?? row.name;
      const description = patch.description === undefined ? row.description : patch.description;
      // Always touch the row: the version trigger then bumps it, also for permission-only changes.
      await tx
        .update(staffRoles)
        .set({ name, description, updatedAt: sql`now()` })
        .where(eq(staffRoles.id, id));
      const after = wanted ?? [...facts.permissions].sort();
      if (wanted) {
        const drop = [...facts.permissions].filter((p) => !wanted.includes(p));
        if (drop.length > 0) {
          await tx
            .delete(staffRolePermissions)
            .where(
              sql`${staffRolePermissions.roleId} = ${id} AND ${inArray(staffRolePermissions.permissionCode, drop)}`,
            );
        }
        const add = wanted.filter((p) => !facts.permissions.has(p));
        if (add.length > 0) {
          await tx
            .insert(staffRolePermissions)
            .values(add.map((permissionCode) => ({ roleId: id, permissionCode })));
        }
      }
      await writeAudit(tx, {
        actor: { type: 'staff', id: actor.userId },
        permission: 'staff.manage',
        action: 'staff.role.updated',
        entityType: 'staff_role',
        entityId: id,
        before: pickAllowed(before, ['name', 'description', 'permissions']),
        after: snapshot(name, description, after),
        request: req,
      });
    });
  } catch (error) {
    if (isUniqueViolation(error, 'staff_roles_name_uq')) throw nameTaken();
    throw error;
  }
  const dto = await getRole(db, id);
  if (!dto) throw new AppError('not-found', 'Not found.');
  return dto;
}

export async function deleteRole(
  db: Db,
  req: AuthRequest,
  actor: StaffPrincipal,
  id: string,
  expectedVersion: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    const facts = await loadRoleFacts(tx, id, true);
    if (!facts) throw new AppError('not-found', 'Not found.');
    if (facts.isSystem) throw new AppError('conflict', 'System roles cannot be deleted.');
    const [row] = await tx.select().from(staffRoles).where(eq(staffRoles.id, id));
    if (!row) throw new AppError('not-found', 'Not found.');
    if (row.version !== expectedVersion) {
      throw new AppError('version-mismatch', 'The role was changed by someone else.');
    }
    assertWithinActor(actor, facts, '/params/id');
    const [inUse] = await tx
      .select({ n: count() })
      .from(staffUsers)
      .where(eq(staffUsers.roleId, id));
    if ((inUse?.n ?? 0) > 0) {
      throw new AppError('conflict', 'The role is assigned to staff users and cannot be deleted.');
    }
    await tx.delete(staffRoles).where(eq(staffRoles.id, id));
    await writeAudit(tx, {
      actor: { type: 'staff', id: actor.userId },
      permission: 'staff.manage',
      action: 'staff.role.deleted',
      entityType: 'staff_role',
      entityId: id,
      before: snapshot(row.name, row.description, [...facts.permissions].sort()),
      request: req,
    });
  });
}
