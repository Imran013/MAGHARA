import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { staffRoles, staffUsers } from '@/db/schema';
import {
  adminRequest,
  createStaff,
  createStaffEnv,
  currentCode,
  fullLogin,
  roleIdOf,
  signedIn,
  tokenFromMail,
  uniqueEmail,
  withId,
  type StaffEnv,
} from '../../helpers/staff';

/**
 * Staff management against real PostgreSQL 18 as the runtime role `mg_app` (npm run test:pg sets
 * TEST_APP_DATABASE_URL). Proves what PGlite cannot: the app role holds every privilege the
 * management module needs (role and invite deletes, idempotency records, token updates), and the
 * unique constraints settle real concurrent writers into one winner with no 500.
 */
const url = process.env.TEST_APP_DATABASE_URL;
if (url && !new URL(url).pathname.replace(/^\//, '').endsWith('_test')) {
  throw new Error('TEST_APP_DATABASE_URL must point at a database whose name ends with _test.');
}

describe.skipIf(!url)('staff management on PostgreSQL 18 as mg_app', () => {
  let handle: DbHandle;
  let env: StaffEnv;
  let owner: Awaited<ReturnType<typeof signedIn>>;
  beforeAll(async () => {
    handle = await createDb(url!, { poolMax: 12 });
    env = await createStaffEnv(undefined, handle);
    owner = await signedIn(env, 'Owner');
  });
  afterAll(async () => {
    await env.close();
  });

  const invite = (body: unknown, key: string) =>
    env.admin.invite(
      adminRequest('/api/v1/admin/staff/invitations', {
        body,
        cookie: owner.cookie,
        headers: { 'idempotency-key': key },
      }),
    );

  it('role create, patch, delete and the audit viewer work for the app role', async () => {
    const name = `PG role ${crypto.randomUUID()}`;
    const created = await env.admin.roleCreate(
      adminRequest('/api/v1/admin/roles', {
        body: { name, permissions: ['catalog.read'] },
        cookie: owner.cookie,
      }),
    );
    expect(created.status).toBe(201);
    const role = (await created.json()) as { id: string; version: number };
    const patched = await env.admin.rolePatch(
      adminRequest(`/api/v1/admin/roles/${role.id}`, {
        method: 'PATCH',
        body: { permissions: ['catalog.read', 'catalog.write'] },
        cookie: owner.cookie,
        headers: { 'if-match': `"${role.version}"` },
      }),
      withId(role.id),
    );
    expect(patched.status).toBe(200);
    const v = ((await patched.json()) as { version: number }).version;
    const gone = await env.admin.roleDelete(
      adminRequest(`/api/v1/admin/roles/${role.id}`, {
        method: 'DELETE',
        body: {},
        cookie: owner.cookie,
        headers: { 'if-match': `"${v}"` },
      }),
      withId(role.id),
    );
    expect(gone.status).toBe(204);
    const audit = await env.admin.audit(
      adminRequest(`/api/v1/admin/audit-log?entityId=${role.id}`, {
        method: 'GET',
        cookie: owner.cookie,
      }),
    );
    const rows = (await audit.json()) as { items: { action: string }[] };
    expect(rows.items.map((i) => i.action).sort()).toEqual([
      'staff.role.created',
      'staff.role.deleted',
      'staff.role.updated',
    ]);
  });

  it('three concurrent creates of one role name: one 201, the rest 409, no 500', async () => {
    const name = `PG race ${crypto.randomUUID()}`;
    const results = await Promise.all(
      [0, 1, 2].map(() =>
        env.admin.roleCreate(
          adminRequest('/api/v1/admin/roles', {
            body: { name, permissions: [] },
            cookie: owner.cookie,
          }),
        ),
      ),
    );
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(
      await env.handle.db.select().from(staffRoles).where(eq(staffRoles.name, name)),
    ).toHaveLength(1);
  });

  it('six concurrent invites with one Idempotency-Key create one account and one mail', async () => {
    const key = crypto.randomUUID();
    const body = {
      email: uniqueEmail('pg-idem'),
      fullName: 'Pg Idem',
      roleId: await roleIdOf(env, 'Support'),
    };
    const mails = env.mail.sent.length;
    const results = await Promise.all([0, 1, 2, 3, 4, 5].map(() => invite(body, key)));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201, 201]);
    const ids = new Set(
      await Promise.all(
        results.map(async (r) => ((await r.json()) as { user: { id: string } }).user.id),
      ),
    );
    expect(ids.size).toBe(1);
    expect(
      await env.handle.db.select().from(staffUsers).where(eq(staffUsers.email, body.email)),
    ).toHaveLength(1);
    expect(env.mail.sent.length).toBe(mails + 1);
  });

  it('invite revoke, disable, 2FA reset and password reset work for the app role', async () => {
    const res = await invite(
      {
        email: uniqueEmail('pg-rev'),
        fullName: 'Pg Revoke',
        roleId: await roleIdOf(env, 'Support'),
      },
      crypto.randomUUID(),
    );
    const pending = ((await res.json()) as { user: { id: string } }).user.id;
    const revoke = await env.admin.inviteRevoke(
      adminRequest(`/api/v1/admin/staff/${pending}/invitation/revoke`, {
        body: {},
        cookie: owner.cookie,
      }),
      withId(pending),
    );
    expect(revoke.status).toBe(204);

    const target = await signedIn(env, 'Support');
    const act = (name: 'disable' | 'enable' | 'reset2fa', path: string) =>
      env.admin[name](
        adminRequest(`/api/v1/admin/staff/${target.id}/${path}`, {
          body: {},
          cookie: owner.cookie,
        }),
        withId(target.id),
      );
    expect((await act('reset2fa', 'reset-2fa')).status).toBe(200);
    expect((await act('disable', 'disable')).status).toBe(200);
    expect((await act('enable', 'enable')).status).toBe(200);

    const user = await createStaff(env, { role: 'Support' });
    await fullLogin(env, user);
    const before = env.mail.sent.length;
    expect(
      (
        await env.routes.passwordReset(
          adminRequest('/api/v1/admin/auth/password-reset', { body: { email: user.email } }),
        )
      ).status,
    ).toBe(202);
    await vi.waitFor(() => expect(env.mail.sent.length).toBe(before + 1));
    env.clock.advance(30_000);
    const done = await env.routes.passwordResetConfirm(
      adminRequest('/api/v1/admin/auth/password-reset/confirm', {
        body: {
          token: tokenFromMail(env.mail.sent[before]!),
          newPassword: 'a very long unique passphrase 5521',
          totpCode: await currentCode(env, user.id),
        },
      }),
    );
    expect(done.status).toBe(200);
  });
});
