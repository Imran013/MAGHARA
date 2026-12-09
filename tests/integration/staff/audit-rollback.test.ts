import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { writeAudit } from '@/server/audit';
import { idempotencyRecords, staffRoles, staffSessions, staffUsers } from '@/db/schema';
import {
  adminRequest,
  createStaff,
  createStaffEnv,
  roleIdOf,
  signedIn,
  withId,
  type StaffEnv,
} from '../../helpers/staff';

/** SEC-49: if the audit insert fails, the change rolls back with it. */
vi.mock('@/server/audit', async (importOriginal) => {
  const original = await importOriginal<{ writeAudit: typeof writeAudit }>();
  return {
    ...original,
    writeAudit: vi.fn(async (...args: Parameters<typeof original.writeAudit>) => {
      if (args[1].action.startsWith('staff.')) throw new Error('audit store down');
      return original.writeAudit(...args);
    }),
  };
});

let env: StaffEnv;
let owner: Awaited<ReturnType<typeof signedIn>>;
beforeAll(async () => {
  env = await createStaffEnv();
  owner = await signedIn(env, 'Owner');
});
afterAll(async () => {
  await env.close();
});

const body = (
  path: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) => adminRequest(path, { body: extra, cookie: owner.cookie, headers });

describe('audit failure rolls the whole change back', () => {
  it('role create leaves no role', async () => {
    const res = await env.admin.roleCreate(
      body('/api/v1/admin/roles', { name: 'Ghost role', permissions: ['catalog.read'] }),
    );
    expect(res.status).toBe(500);
    expect(
      await env.handle.db.select().from(staffRoles).where(eq(staffRoles.name, 'Ghost role')),
    ).toHaveLength(0);
  });

  it('disable keeps the account active and its sessions alive', async () => {
    const target = await signedIn(env, 'Support');
    const res = await env.admin.disable(
      body(`/api/v1/admin/staff/${target.id}/disable`),
      withId(target.id),
    );
    expect(res.status).toBe(500);
    const [user] = await env.handle.db
      .select()
      .from(staffUsers)
      .where(eq(staffUsers.id, target.id));
    expect(user?.status).toBe('active');
    const sessions = await env.handle.db
      .select()
      .from(staffSessions)
      .where(eq(staffSessions.staffUserId, target.id));
    expect(sessions.some((s) => s.revokedAt === null)).toBe(true);
    const me = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: target.cookie }),
    );
    expect(me.status).toBe(200);
  });

  it('invite leaves no user, no idempotency record and sends no mail', async () => {
    const key = crypto.randomUUID();
    const sent = env.mail.sent.length;
    const res = await env.admin.invite(
      body(
        '/api/v1/admin/staff/invitations',
        {
          email: 'ghost@example.invalid',
          fullName: 'Ghost Person',
          roleId: await roleIdOf(env, 'Support'),
        },
        { 'idempotency-key': key },
      ),
    );
    expect(res.status).toBe(500);
    expect(
      await env.handle.db
        .select()
        .from(staffUsers)
        .where(eq(staffUsers.email, 'ghost@example.invalid')),
    ).toHaveLength(0);
    expect(
      await env.handle.db.select().from(idempotencyRecords).where(eq(idempotencyRecords.key, key)),
    ).toHaveLength(0);
    expect(env.mail.sent.length).toBe(sent);
  });

  it('reset-2fa keeps TOTP enrolled', async () => {
    const target = await signedIn(env, 'Support');
    const res = await env.admin.reset2fa(
      body(`/api/v1/admin/staff/${target.id}/reset-2fa`),
      withId(target.id),
    );
    expect(res.status).toBe(500);
    const [user] = await env.handle.db
      .select()
      .from(staffUsers)
      .where(eq(staffUsers.id, target.id));
    expect(user?.totpEnabledAt).not.toBeNull();
  });
});

it('the mock only affects staff.* actions: logins (auth.*) still work', async () => {
  const user = await createStaff(env, { role: 'Support' });
  const res = await env.routes.login(
    adminRequest('/api/v1/admin/auth/login', {
      body: { email: user.email, password: user.password },
    }),
  );
  expect(res.status).toBe(200);
});
