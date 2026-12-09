import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, staffRolePermissions, staffRoles } from '@/db/schema';
import { PERMISSION_CODES } from '@/db/seed/catalog';
import {
  adminRequest,
  createStaffEnv,
  fullLogin,
  problemOf,
  roleIdOf,
  signedIn,
  withId,
  type StaffEnv,
} from '../../helpers/staff';

let env: StaffEnv;
let owner: Awaited<ReturnType<typeof signedIn>>;
let admin: Awaited<ReturnType<typeof signedIn>>;
let reader: Awaited<ReturnType<typeof signedIn>>;

beforeAll(async () => {
  env = await createStaffEnv();
  owner = await signedIn(env, 'Owner');
  admin = await signedIn(env, 'Role Admin', ['staff.read', 'staff.manage', 'catalog.read']);
  reader = await signedIn(env, 'Role Reader', ['staff.read']);
});
afterAll(async () => {
  await env.close();
});

const ROLES = '/api/v1/admin/roles';
const get = (cookie: string, path = ROLES) =>
  env.admin.rolesList(adminRequest(path, { method: 'GET', cookie }));
const create = (cookie: string, body: unknown) =>
  env.admin.roleCreate(adminRequest(ROLES, { body, cookie }));
const patch = (cookie: string, id: string, body: unknown, ifMatch?: string) =>
  env.admin.rolePatch(
    adminRequest(`${ROLES}/${id}`, {
      method: 'PATCH',
      body,
      cookie,
      ...(ifMatch ? { headers: { 'if-match': ifMatch } } : {}),
    }),
    withId(id),
  );
const del = (cookie: string, id: string, ifMatch?: string) =>
  env.admin.roleDelete(
    adminRequest(`${ROLES}/${id}`, {
      method: 'DELETE',
      body: {},
      cookie,
      ...(ifMatch ? { headers: { 'if-match': ifMatch } } : {}),
    }),
    withId(id),
  );
const one = (cookie: string, id: string) =>
  env.admin.roleGet(adminRequest(`${ROLES}/${id}`, { method: 'GET', cookie }), withId(id));

interface RoleJson {
  id: string;
  name: string;
  isOwner: boolean;
  isSystem: boolean;
  permissions: string[];
  userCount: number;
  version: number;
}

describe('roles: read', () => {
  it('lists system and custom roles; Owner resolves to the whole catalog, others to their rows', async () => {
    const res = await get(reader.cookie);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: RoleJson[]; nextCursor: null };
    const byName = new Map(body.items.map((r) => [r.name, r]));
    expect(byName.get('Owner')?.permissions).toEqual([...PERMISSION_CODES].sort());
    expect(byName.get('Owner')?.isOwner).toBe(true);
    expect(byName.get('Role Reader')?.permissions).toEqual(['staff.read']);
    expect(byName.get('Role Reader')?.userCount).toBe(1);
    expect(byName.get('Support')?.isSystem).toBe(true);
  });

  it('GET one returns an ETag equal to the version; unknown id is 404', async () => {
    const id = await roleIdOf(env, 'Role Reader');
    const res = await one(reader.cookie, id);
    expect(res.status).toBe(200);
    const role = (await res.json()) as RoleJson;
    expect(res.headers.get('etag')).toBe(`"${role.version}"`);
    const missing = await one(reader.cookie, '018f0000-0000-7000-8000-000000000000');
    expect(missing.status).toBe(404);
  });

  it('GET /permissions lists the whole catalog', async () => {
    const res = await env.admin.permissions(
      adminRequest('/api/v1/admin/permissions', { method: 'GET', cookie: reader.cookie }),
    );
    const body = (await res.json()) as { items: { code: string }[] };
    expect(body.items.map((i) => i.code)).toEqual([...PERMISSION_CODES]);
  });
});

describe('roles: access control', () => {
  it('rejects anonymous callers (401) and callers without the permission (403)', async () => {
    expect((await get('')).status).toBe(401);
    const denied = await create(reader.cookie, { name: 'Nope', permissions: [] });
    expect(denied.status).toBe(403);
    expect((await problemOf(denied)).type).toMatch(/\/forbidden$/);
  });

  it('role writes need a step-up: a stale TOTP verification is 401 two-factor-required', async () => {
    const user = await signedIn(env, 'Role Admin');
    env.clock.advance(11 * 60_000);
    const res = await create(user.cookie, { name: 'Stale', permissions: [] });
    expect(res.status).toBe(401);
    expect((await problemOf(res)).type).toMatch(/\/two-factor-required$/);
    // Re-login restores a fresh verification for the shared actors used below.
    for (const u of [owner, admin, reader]) {
      const fresh = await fullLogin(env, u);
      u.cookie = fresh.cookie;
    }
  });
});

describe('roles: create', () => {
  it('creates a role, answers 201 with Location and ETag, and audits in the same transaction', async () => {
    const res = await create(admin.cookie, {
      name: 'Catalog viewer',
      description: 'Read the catalog',
      permissions: ['catalog.read', 'staff.read', 'catalog.read'],
    });
    expect(res.status).toBe(201);
    const role = (await res.json()) as RoleJson;
    expect(role.permissions).toEqual(['catalog.read', 'staff.read']);
    expect(res.headers.get('location')).toBe(`${ROLES}/${role.id}`);
    expect(res.headers.get('etag')).toBe(`"${role.version}"`);
    const [row] = await env.handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'staff.role.created'), eq(auditLog.entityId, role.id)));
    expect(row?.actorId).toBe(admin.id);
    expect(row?.permission).toBe('staff.manage');
    expect(row?.requestId).toBe(res.headers.get('x-request-id'));
    expect(row?.after).toMatchObject({
      name: 'Catalog viewer',
      permissions: ['catalog.read', 'staff.read'],
    });
  });

  it('refuses to grant a permission the actor does not hold (SEC-45) and leaves nothing behind', async () => {
    const res = await create(admin.cookie, { name: 'Escalator', permissions: ['payments.refund'] });
    expect(res.status).toBe(403);
    const rows = await env.handle.db
      .select()
      .from(staffRoles)
      .where(eq(staffRoles.name, 'Escalator'));
    expect(rows).toHaveLength(0);
    const audits = await env.handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'staff.role.created'), eq(auditLog.actorId, admin.id)));
    expect(audits.every((a) => (a.after as { name: string }).name !== 'Escalator')).toBe(true);
  });

  it('an Owner may grant any permission', async () => {
    const res = await create(owner.cookie, { name: 'Refunder', permissions: ['payments.refund'] });
    expect(res.status).toBe(201);
  });

  it('rejects unknown permission codes with a pointer, duplicate names (case-insensitive) with 409', async () => {
    const bad = await create(owner.cookie, {
      name: 'Weird',
      permissions: ['catalog.read', 'nope.nope'],
    });
    expect(bad.status).toBe(422);
    expect((await problemOf(bad)).errors?.[0]?.pointer).toBe('/body/permissions/1');
    const dup = await create(owner.cookie, { name: 'catalog VIEWER', permissions: [] });
    expect(dup.status).toBe(409);
  });

  it('rejects unknown fields (mass assignment) and bad names', async () => {
    const mass = await create(owner.cookie, { name: 'Mass', permissions: [], isOwner: true });
    expect(mass.status).toBe(422);
    const blank = await create(owner.cookie, { name: '   ', permissions: [] });
    expect(blank.status).toBe(422);
    const long = await create(owner.cookie, { name: 'x'.repeat(61), permissions: [] });
    expect(long.status).toBe(422);
  });
});

describe('roles: update (If-Match, merge patch)', () => {
  async function fresh(name: string, permissions: string[]): Promise<RoleJson> {
    const res = await create(owner.cookie, { name, permissions });
    return (await res.json()) as RoleJson;
  }

  it('needs If-Match (422), answers 412 on a stale version, and bumps the version on success', async () => {
    const role = await fresh('Patchable', ['catalog.read']);
    const noHeader = await patch(owner.cookie, role.id, { description: 'x' });
    expect(noHeader.status).toBe(422);
    expect((await problemOf(noHeader)).errors?.[0]?.pointer).toBe('/headers/if-match');
    const stale = await patch(owner.cookie, role.id, { description: 'x' }, '"999"');
    expect(stale.status).toBe(412);
    const ok = await patch(
      owner.cookie,
      role.id,
      { description: 'now described', permissions: ['catalog.read', 'catalog.write'] },
      `"${role.version}"`,
    );
    expect(ok.status).toBe(200);
    const updated = (await ok.json()) as RoleJson;
    expect(updated.permissions).toEqual(['catalog.read', 'catalog.write']);
    expect(updated.version).toBeGreaterThan(role.version);
    expect(ok.headers.get('etag')).toBe(`"${updated.version}"`);
    // The old version no longer matches.
    expect(
      (await patch(owner.cookie, role.id, { description: 'y' }, `"${role.version}"`)).status,
    ).toBe(412);
  });

  it('permission-only edits also bump the version, drop removed grants and audit before/after', async () => {
    const role = await fresh('Shrinking', ['catalog.read', 'catalog.write']);
    const res = await patch(
      owner.cookie,
      role.id,
      { permissions: ['catalog.read'] },
      `"${role.version}"`,
    );
    const updated = (await res.json()) as RoleJson;
    expect(updated.version).toBeGreaterThan(role.version);
    const grants = await env.handle.db
      .select()
      .from(staffRolePermissions)
      .where(eq(staffRolePermissions.roleId, role.id));
    expect(grants.map((g) => g.permissionCode)).toEqual(['catalog.read']);
    const [row] = await env.handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'staff.role.updated'), eq(auditLog.entityId, role.id)));
    expect(row?.before).toMatchObject({ permissions: ['catalog.read', 'catalog.write'] });
    expect(row?.after).toMatchObject({ permissions: ['catalog.read'] });
  });

  it('description null clears it; an empty patch is 422', async () => {
    const role = await fresh('Describable', []);
    const set = await patch(owner.cookie, role.id, { description: 'text' }, `"${role.version}"`);
    const v2 = (await set.json()) as RoleJson & { description: string | null };
    expect(v2.description).toBe('text');
    const cleared = await patch(owner.cookie, role.id, { description: null }, `"${v2.version}"`);
    expect(((await cleared.json()) as { description: string | null }).description).toBeNull();
    expect((await patch(owner.cookie, role.id, {}, `"${v2.version}"`)).status).toBe(422);
  });

  it('refuses to extend a role beyond the actor, and to edit a role wider than the actor', async () => {
    const narrow = await fresh('Narrow', ['catalog.read']);
    const grow = await patch(
      admin.cookie,
      narrow.id,
      { permissions: ['catalog.read', 'payments.refund'] },
      `"${narrow.version}"`,
    );
    expect(grow.status).toBe(403);
    const wide = await fresh('Wide', ['catalog.read', 'payments.refund']);
    const touch = await patch(
      admin.cookie,
      wide.id,
      { description: 'hijack' },
      `"${wide.version}"`,
    );
    expect(touch.status).toBe(403);
    const drop = await del(admin.cookie, wide.id, `"${wide.version}"`);
    expect(drop.status).toBe(403);
  });

  it('the Owner role is immutable; system roles cannot be renamed but their permissions can change', async () => {
    const ownerRole = await roleIdOf(env, 'Owner');
    const ownerRes = await one(owner.cookie, ownerRole);
    const ownerJson = (await ownerRes.json()) as RoleJson;
    const edit = await patch(
      owner.cookie,
      ownerRole,
      { description: 'x' },
      `"${ownerJson.version}"`,
    );
    expect(edit.status).toBe(409);

    const supportId = await roleIdOf(env, 'Support');
    const sup = (await (await one(owner.cookie, supportId)).json()) as RoleJson;
    const rename = await patch(owner.cookie, supportId, { name: 'Helpdesk' }, `"${sup.version}"`);
    expect(rename.status).toBe(409);
    const tweak = await patch(
      owner.cookie,
      supportId,
      { permissions: [...sup.permissions, 'inventory.read'] },
      `"${sup.version}"`,
    );
    expect(tweak.status).toBe(200);
    const back = (await tweak.json()) as RoleJson;
    await patch(owner.cookie, supportId, { permissions: sup.permissions }, `"${back.version}"`);
  });
});

describe('roles: delete', () => {
  it('deletes an unused custom role (204) with an audit row; stale version is 412', async () => {
    const created = (await (
      await create(owner.cookie, { name: 'Disposable', permissions: ['catalog.read'] })
    ).json()) as RoleJson;
    expect((await del(owner.cookie, created.id, '"999"')).status).toBe(412);
    expect((await del(owner.cookie, created.id)).status).toBe(422);
    const res = await del(owner.cookie, created.id, `"${created.version}"`);
    expect(res.status).toBe(204);
    expect(
      await env.handle.db.select().from(staffRoles).where(eq(staffRoles.id, created.id)),
    ).toHaveLength(0);
    const [row] = await env.handle.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'staff.role.deleted'), eq(auditLog.entityId, created.id)));
    expect(row?.before).toMatchObject({ name: 'Disposable' });
  });

  it('refuses a role in use and system roles (409), leaving the role intact', async () => {
    const inUse = await roleIdOf(env, 'Role Reader');
    const v = ((await (await one(owner.cookie, inUse)).json()) as RoleJson).version;
    expect((await del(owner.cookie, inUse, `"${v}"`)).status).toBe(409);
    const supportId = await roleIdOf(env, 'Support');
    const sv = ((await (await one(owner.cookie, supportId)).json()) as RoleJson).version;
    expect((await del(owner.cookie, supportId, `"${sv}"`)).status).toBe(409);
    expect(
      await env.handle.db.select().from(staffRoles).where(eq(staffRoles.id, inUse)),
    ).toHaveLength(1);
  });
});
