import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { auditLog, staffRecoveryCodes } from '@/db/schema';
import {
  adminRequest,
  cookieOf,
  createStaff,
  createStaffEnv,
  currentCode,
  fullLogin,
  freshIp,
  type StaffEnv,
} from '../../helpers/staff';

/**
 * Staff auth against real PostgreSQL 18 as the runtime role `mg_app` (npm run test:pg sets
 * TEST_APP_DATABASE_URL). Proves what PGlite cannot: bytea round trips through node-postgres, the
 * app role's privileges for every statement the module issues (audit INSERT, rate_limits upsert,
 * session writes), and that single-use codes hold under real concurrent connections.
 */
const url = process.env.TEST_APP_DATABASE_URL;
if (url && !new URL(url).pathname.replace(/^\//, '').endsWith('_test')) {
  throw new Error('TEST_APP_DATABASE_URL must point at a database whose name ends with _test.');
}

describe.skipIf(!url)('staff auth on PostgreSQL 18 as mg_app', () => {
  let handle: DbHandle;
  let env: StaffEnv;
  beforeAll(async () => {
    handle = await createDb(url!, { poolMax: 12 });
    env = await createStaffEnv(undefined, handle);
  });
  afterAll(async () => {
    await env.close();
  });

  const login = (email: string, password: string, ip = freshIp()) =>
    env.routes.login(adminRequest('/api/v1/admin/auth/login', { body: { email, password }, ip }));

  it('enrols, signs in, reads /me and logs out; audit rows are written by the app role', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const first = await fullLogin(env, user);
    const me = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: first.cookie }),
    );
    expect(me.status).toBe(200);
    const out = await env.routes.logout(
      adminRequest('/api/v1/admin/auth/logout', { cookie: first.cookie }),
    );
    expect(out.status).toBe(204);
    const actions = (
      await env.handle.db
        .select({ action: auditLog.action })
        .from(auditLog)
        .where(eq(auditLog.actorId, user.id))
    ).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'auth.staff.login.password_ok',
        'auth.staff.totp.enrolled',
        'auth.staff.login.ok',
        'auth.staff.logout',
      ]),
    );
  });

  it('locks after 5 failures (rate_limits upsert works for the app role)', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    for (let i = 0; i < 5; i++)
      expect((await login(user.email, 'wrong password here')).status).toBe(401);
    expect((await login(user.email, user.password)).status).toBe(429);
  });

  it('a recovery code redeemed by 8 concurrent connections works exactly once', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { recoveryCodes } = await fullLogin(env, user);
    const partials: string[] = [];
    for (let i = 0; i < 8; i++) {
      const res = await login(user.email, user.password);
      partials.push(cookieOf(res)!);
    }
    const code = recoveryCodes![0]!;
    const results = await Promise.all(
      partials.map((cookie) =>
        env.routes.recovery(
          adminRequest('/api/v1/admin/auth/recovery', { body: { recoveryCode: code }, cookie }),
        ),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const used = await env.handle.db
      .select({ usedAt: staffRecoveryCodes.usedAt })
      .from(staffRecoveryCodes)
      .where(eq(staffRecoveryCodes.staffUserId, user.id));
    expect(used.filter((r) => r.usedAt !== null)).toHaveLength(1);
  });

  it('one TOTP code verified by 8 concurrent connections is accepted exactly once (no replay)', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    await fullLogin(env, user);
    env.clock.advance(60_000);
    const partials: string[] = [];
    for (let i = 0; i < 8; i++) partials.push(cookieOf(await login(user.email, user.password))!);
    const code = await currentCode(env, user.id, 1);
    const results = await Promise.all(
      partials.map((cookie) =>
        env.routes.totp(adminRequest('/api/v1/admin/auth/totp', { body: { code }, cookie })),
      ),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });
});
