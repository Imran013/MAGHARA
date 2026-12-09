import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { staffSessions, staffUsers } from '@/db/schema';
import { defineRoute, json } from '@/server/http';
import { sha256 } from '@/server/staff/tokens';
import {
  adminRequest,
  createStaff,
  createStaffEnv,
  currentCode,
  fullLogin,
  grantPermission,
  problemOf,
  type StaffEnv,
} from '../../helpers/staff';

let env: StaffEnv;
beforeAll(async () => {
  env = await createStaffEnv();
});
afterAll(async () => {
  await env.close();
});

const MIN = 60_000;
const me = (cookie: string) =>
  env.routes.me(adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie }));

describe('session lifetimes (SEC-34)', () => {
  it('stores only the SHA-256 of the token, never the token', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { cookie } = await fullLogin(env, user);
    const token = cookie.split('=')[1]!;
    const rows = await env.handle.db
      .select({ hash: staffSessions.tokenHash })
      .from(staffSessions)
      .where(eq(staffSessions.staffUserId, user.id));
    const hashes = rows.map((r) => Buffer.from(r.hash).toString('hex'));
    expect(hashes).toContain(sha256(token).toString('hex'));
    expect(JSON.stringify(rows)).not.toContain(token);
  });

  it('idle expiry: 30 minutes without a request ends the session', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { cookie } = await fullLogin(env, user);
    env.clock.advance(29 * MIN);
    expect((await me(cookie)).status).toBe(200);
    env.clock.advance(31 * MIN);
    expect((await me(cookie)).status).toBe(401);
  });

  it('activity slides the idle window but never past the 12 h absolute limit', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { cookie } = await fullLogin(env, user);
    const started = env.clock.now.getTime();
    // Keep the session busy every 20 minutes: it must survive far longer than 30 minutes ...
    for (let i = 0; i < 45; i++) {
      env.clock.advance(20 * MIN);
      if (env.clock.now.getTime() - started >= 12 * 60 * MIN - 20 * MIN) break;
      expect((await me(cookie)).status).toBe(200);
    }
    expect(env.clock.now.getTime() - started).toBeGreaterThan(11 * 60 * MIN);
    // ... until 12 h after creation, whatever the activity.
    env.clock.advance(started + 12 * 60 * MIN + 1 - env.clock.now.getTime());
    expect((await me(cookie)).status).toBe(401);
  });

  it('a partial session (password only) lives 5 minutes', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    await fullLogin(env, user);
    env.clock.advance(MIN);
    const login = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: user.password },
      }),
    );
    const partial = login.headers.get('set-cookie')!.split(';', 1)[0]!;
    env.clock.advance(5 * MIN + 1000);
    const res = await env.routes.totp(
      adminRequest('/api/v1/admin/auth/totp', {
        body: { code: await currentCode(env, user.id, 1) },
        cookie: partial,
      }),
    );
    expect(res.status).toBe(401);
  });

  it('a disabled user loses access on the next request', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { cookie } = await fullLogin(env, user);
    await env.handle.db
      .update(staffUsers)
      .set({ status: 'disabled' })
      .where(eq(staffUsers.id, user.id));
    expect((await me(cookie)).status).toBe(401);
  });

  it('rejects a missing, malformed or foreign cookie with a generic 401', async () => {
    for (const cookie of [
      '',
      '__Host-mg_staff=',
      '__Host-mg_staff=AAAA',
      'other=1',
      '__Host-mg_staff=%00',
    ]) {
      const res = await env.routes.me(
        adminRequest('/api/v1/admin/auth/me', { method: 'GET', ...(cookie ? { cookie } : {}) }),
      );
      expect(res.status).toBe(401);
      expect((await problemOf(res)).type).toMatch(/unauthenticated$/);
    }
  });
});

describe('permission guard (SEC-43) and step-up (SEC-42)', () => {
  it('Owner resolves every permission in code; other roles only their rows', async () => {
    const owner = await createStaff(env, { role: 'Owner' });
    const support = await createStaff(env, { role: 'Support' });
    const o = await fullLogin(env, owner);
    const s = await fullLogin(env, support);
    const ownerMe = (await (await me(o.cookie)).json()) as { permissions: string[] };
    const supportMe = (await (await me(s.cookie)).json()) as { permissions: string[] };
    expect(ownerMe.permissions).toHaveLength(28);
    expect(supportMe.permissions).toEqual([
      'customers.read',
      'delivery.read',
      'orders.read',
      'payments.read',
    ]);
  });

  it('403 without the permission, 200 with it; roles are read from the DB on every request', async () => {
    const user = await createStaff(env, { role: 'Catalog editor' });
    const { cookie } = await fullLogin(env, user);
    const call = () =>
      env.readOnly(adminRequest('/api/v1/admin/test/read', { method: 'GET', cookie }));
    const denied = await call();
    expect(denied.status).toBe(403);
    expect((await problemOf(denied)).type).toMatch(/forbidden$/);
    expect(env.lines().some((l) => l.event === 'security.permission_denied')).toBe(true);
    await grantPermission(env, 'Catalog editor', 'orders.read');
    expect((await call()).status).toBe(200);
  });

  it('unauthenticated and partial sessions never reach a guarded handler', async () => {
    const none = await env.readOnly(adminRequest('/api/v1/admin/test/read', { method: 'GET' }));
    expect(none.status).toBe(401);
    const user = await createStaff(env, { role: 'Manager' });
    const login = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: user.password },
      }),
    );
    const partial = login.headers.get('set-cookie')!.split(';', 1)[0]!;
    const res = await env.readOnly(
      adminRequest('/api/v1/admin/test/read', { method: 'GET', cookie: partial }),
    );
    expect(res.status).toBe(401);
    expect((await problemOf(res)).type).toMatch(/two-factor-required$/);
  });

  it('step-up: a fresh session passes, an old one gets 401 two-factor-required until step-up', async () => {
    const user = await createStaff(env, { role: 'Owner' });
    const { cookie } = await fullLogin(env, user);
    const call = () =>
      env.guarded(adminRequest('/api/v1/admin/test/guarded', { method: 'POST', body: {}, cookie }));
    expect((await call()).status).toBe(200);

    env.clock.advance(11 * MIN); // still inside the 30 min idle window, beyond the 10 min step-up window
    const stale = await call();
    expect(stale.status).toBe(401);
    expect((await problemOf(stale)).type).toMatch(/two-factor-required$/);

    const stepUp = await env.routes.stepUp(
      adminRequest('/api/v1/admin/auth/step-up', {
        body: { totpCode: await currentCode(env, user.id, 1) },
        cookie,
      }),
    );
    expect(stepUp.status).toBe(200);
    expect(stepUp.headers.get('set-cookie')).toBeNull(); // no rotation
    expect((await call()).status).toBe(200);
  });

  it('step-up rejects a wrong code and a replayed one', async () => {
    const user = await createStaff(env, { role: 'Owner' });
    const { cookie } = await fullLogin(env, user);
    env.clock.advance(MIN);
    const post = (body: unknown) =>
      env.routes.stepUp(adminRequest('/api/v1/admin/auth/step-up', { body, cookie }));
    expect((await post({ totpCode: '000000' })).status).toBe(401);
    const code = await currentCode(env, user.id, 1);
    expect((await post({ totpCode: code })).status).toBe(200);
    expect((await post({ totpCode: code })).status).toBe(401);
  });

  it('the partial-only endpoints refuse a fully verified session', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { cookie } = await fullLogin(env, user);
    const res = await env.routes.enroll(
      adminRequest('/api/v1/admin/auth/totp/enroll', { body: {}, cookie }),
    );
    expect(res.status).toBe(409);
  });
});

describe('defineRoute auth declarations (SEC-43)', () => {
  const noop = () => json({});
  it('refuses a staff route without a permission', () => {
    expect(() => defineRoute({ route: '/api/v1/admin/x', auth: 'staff', handler: noop })).toThrow(
      /permission/,
    );
  });
  it('allows the public auth routes and rejects staff options on public routes', () => {
    expect(() =>
      defineRoute({ route: '/api/v1/admin/auth/login', auth: 'public', handler: noop }),
    ).not.toThrow();
    expect(() =>
      defineRoute({ route: '/api/v1/things', auth: 'public', stepUp: true, handler: noop }),
    ).toThrow();
  });
});

describe('last-Owner guard surfaces as a conflict problem, not a 500 (MG-049 note)', () => {
  it('maps the deferred 23514 raised at COMMIT to 409 and rolls the change back', async () => {
    const solo = await createStaffEnv(); // its own database: this Owner is the only active one
    try {
      const owner = await createStaff(solo, { role: 'Owner' });
      const route = defineRoute({
        route: '/api/v1/admin/test/disable-owner',
        auth: 'staff',
        permission: 'staff.manage',
        deps: solo.deps,
        handler: async ({ ctx }) => {
          // READ COMMITTED (the default); the guard fires when the transaction commits.
          await ctx.db.transaction(async (tx) => {
            await tx
              .update(staffUsers)
              .set({ status: 'disabled' })
              .where(eq(staffUsers.id, owner.id));
          });
          return json({ ok: true });
        },
      });
      const { cookie } = await fullLogin(solo, owner);
      const res = await route(
        adminRequest('/api/v1/admin/test/disable-owner', { body: {}, cookie }),
      );
      expect(res.status).toBe(409);
      const problem = await problemOf(res);
      expect(problem.type).toMatch(/\/problems\/conflict$/);
      expect(JSON.stringify(problem)).not.toMatch(/trigger|constraint|staff_users/i);
      const [row] = await solo.handle.db
        .select({ status: staffUsers.status })
        .from(staffUsers)
        .where(eq(staffUsers.id, owner.id));
      expect(row?.status).toBe('active');
    } finally {
      await solo.close();
    }
  });
});
