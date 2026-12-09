import { permissions, staffRolePermissions, staffRoles } from '../schema';
import { PERMISSION_CATALOG, SYSTEM_ROLES } from './catalog';
import type { SeedModule } from './index';

/**
 * Mirrors migration 0003 (permission catalog + system roles) so a restored database is repaired. Idempotent;
 * never overwrites edits. Seeds NO staff accounts or credentials (ADR-018): the first Owner is created by
 * the `staff:bootstrap` command.
 */
export const identitySeed: SeedModule = {
  name: 'identity',
  async run(db) {
    await db
      .insert(permissions)
      .values(PERMISSION_CATALOG.map(([code, description]) => ({ code, description })))
      .onConflictDoNothing();
    // Only roles created by this run get their default permissions: later admin edits are never re-applied over.
    const created = await db
      .insert(staffRoles)
      .values(
        SYSTEM_ROLES.map((r) => ({
          name: r.name,
          description: r.description,
          isSystem: true,
          isOwner: r.isOwner,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: staffRoles.id, name: staffRoles.name });
    const idByName = new Map(created.map((r) => [r.name.toLowerCase(), r.id]));
    const rows = SYSTEM_ROLES.flatMap((r) => {
      const roleId = idByName.get(r.name.toLowerCase());
      return roleId === undefined
        ? []
        : r.permissions.map((permissionCode) => ({ roleId, permissionCode }));
    });
    if (rows.length > 0) await db.insert(staffRolePermissions).values(rows).onConflictDoNothing();
  },
};
