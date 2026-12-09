import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, staffRecoveryCodes, staffSessions, staffUsers } from '@/db/schema';
import {
  adminRequest,
  cookieOf,
  createStaff,
  createStaffEnv,
  currentCode,
  fullLogin,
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

const loginReq = (email: string, password: string, ip?: string) =>
  adminRequest('/api/v1/admin/auth/login', { body: { email, password }, ...(ip ? { ip } : {}) });

describe('staff login, forced TOTP enrolment (S1.1)', () => {
  it('first login forces enrolment: partial session, cookie attributes, then full session', async () => {
    const user = await createStaff(env, { role: 'Owner' });
    const login = await env.routes.login(loginReq(user.email, user.password));
    expect(login.status).toBe(200);
    expect(await login.json()).toEqual({ state: 'two-factor-required', method: 'enroll' });
    expect(login.headers.get('cache-control')).toBe('private, no-store');

    const setCookie = login.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/^__Host-mg_staff=[A-Z2-7]{52}; /);
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Max-Age=300');
    expect(setCookie.toLowerCase()).not.toContain('domain');
    const partial = cookieOf(login)!;

    // A partial session reaches no protected route.
    const me1 = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: partial }),
    );
    expect(me1.status).toBe(401);
    expect((await problemOf(me1)).type).toMatch(/\/problems\/two-factor-required$/);

    const start = await env.routes.enroll(
      adminRequest('/api/v1/admin/auth/totp/enroll', { body: {}, cookie: partial }),
    );
    expect(start.status).toBe(200);
    const started = (await start.json()) as { secret: string; otpauthUri: string };
    expect(started.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(started.otpauthUri).toMatch(/^otpauth:\/\/totp\//);

    const [pending] = await env.handle.db
      .select({
        enc: staffUsers.totpSecretEnc,
        keyId: staffUsers.totpKeyId,
        enabled: staffUsers.totpEnabledAt,
      })
      .from(staffUsers)
      .where(eq(staffUsers.id, user.id));
    expect(pending?.enabled).toBeNull();
    expect(pending?.keyId).toBe(1);
    // AES-GCM blob: 12 nonce + 20 secret + 16 tag; the plain secret is not in it.
    expect(pending?.enc?.length).toBe(48);

    const wrong = await env.routes.enroll(
      adminRequest('/api/v1/admin/auth/totp/enroll', { body: { code: '000000' }, cookie: partial }),
    );
    expect(wrong.status).toBe(401);

    const done = await env.routes.enroll(
      adminRequest('/api/v1/admin/auth/totp/enroll', {
        body: { code: await currentCode(env, user.id) },
        cookie: partial,
      }),
    );
    expect(done.status).toBe(200);
    const body = (await done.json()) as { state: string; recoveryCodes: string[] };
    expect(body.state).toBe('authenticated');
    expect(body.recoveryCodes).toHaveLength(10);
    for (const c of body.recoveryCodes) expect(c).toMatch(/^([A-Z2-7]{4}-){5}[A-Z2-7]{4}$/);
    const full = cookieOf(done)!;
    expect(full).not.toBe(partial);
    expect(done.headers.get('set-cookie')).toContain('Max-Age=43200');

    const me2 = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: full }),
    );
    expect(me2.status).toBe(200);
    const me = (await me2.json()) as {
      email: string;
      permissions: string[];
      role: { isOwner: boolean };
    };
    expect(me.email).toBe(user.email);
    expect(me.role.isOwner).toBe(true);
    expect(me.permissions).toContain('staff.manage');
    expect(JSON.stringify(me)).not.toMatch(/hash|secret|totp/i);

    // The partial token died when it was promoted (rotation).
    const old = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie: partial }),
    );
    expect(old.status).toBe(401);

    // Recovery codes are stored hashed only.
    const rows = await env.handle.db
      .select({ hash: staffRecoveryCodes.codeHash })
      .from(staffRecoveryCodes)
      .where(eq(staffRecoveryCodes.staffUserId, user.id));
    expect(rows).toHaveLength(10);
    expect(rows.every((r) => r.hash.length === 32)).toBe(true);
  });

  it('later logins ask for TOTP; a code is single-use and accepted within +-1 step only', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    await fullLogin(env, user); // enrols

    env.clock.advance(60_000);
    const login = await env.routes.login(loginReq(user.email, user.password));
    expect(await login.json()).toEqual({ state: 'two-factor-required', method: 'verify' });
    const partial = cookieOf(login)!;

    const totp = (code: string) =>
      env.routes.totp(adminRequest('/api/v1/admin/auth/totp', { body: { code }, cookie: partial }));

    // Two steps in the future is outside the window; the previous step is already consumed.
    expect((await totp(await currentCode(env, user.id, 2))).status).toBe(401);
    expect((await totp(await currentCode(env, user.id, -2))).status).toBe(401);
    // +1 step is inside the window.
    const ok = await totp(await currentCode(env, user.id, 1));
    expect(ok.status).toBe(200);

    // Replay: the same (or an older) step can never be used again, even on a new partial session.
    const again = await env.routes.login(loginReq(user.email, user.password));
    const partial2 = cookieOf(again)!;
    const replay = await env.routes.totp(
      adminRequest('/api/v1/admin/auth/totp', {
        body: { code: await currentCode(env, user.id, 1) },
        cookie: partial2,
      }),
    );
    expect(replay.status).toBe(401);
    const older = await env.routes.totp(
      adminRequest('/api/v1/admin/auth/totp', {
        body: { code: await currentCode(env, user.id, 0) },
        cookie: partial2,
      }),
    );
    expect(older.status).toBe(401);
  });

  it('a recovery code works exactly once and is audited', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { recoveryCodes } = await fullLogin(env, user);
    const code = recoveryCodes![0]!;

    const attempt = async (c: string) => {
      const login = await env.routes.login(loginReq(user.email, user.password));
      return env.routes.recovery(
        adminRequest('/api/v1/admin/auth/recovery', {
          body: { recoveryCode: c },
          cookie: cookieOf(login)!,
        }),
      );
    };
    const first = await attempt(code.toLowerCase().replaceAll('-', ' '));
    expect(first.status).toBe(200);
    expect(cookieOf(first)).toBeDefined();
    expect((await attempt(code)).status).toBe(401);
    expect((await attempt(recoveryCodes![1]!)).status).toBe(200);

    const audit = await env.handle.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.actorId, user.id));
    expect(audit.filter((a) => a.action === 'auth.staff.recovery_code.used')).toHaveLength(2);
  });

  it('logout revokes the session server-side and clears the cookie with identical attributes', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { cookie } = await fullLogin(env, user);
    const res = await env.routes.logout(adminRequest('/api/v1/admin/auth/logout', { cookie }));
    expect(res.status).toBe(204);
    const cleared = res.headers.get('set-cookie') ?? '';
    expect(cleared).toContain('__Host-mg_staff=;');
    expect(cleared).toContain('Max-Age=0');
    expect(cleared).toContain('Secure');
    expect(cleared).toContain('HttpOnly');
    expect(cleared).toContain('SameSite=Strict');
    const me = await env.routes.me(
      adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie }),
    );
    expect(me.status).toBe(401);
    const audit = await env.handle.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.actorId, user.id));
    expect(audit.map((a) => a.action)).toContain('auth.staff.logout');
  });

  it('a fourth full session revokes the oldest (max 3)', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const first = await fullLogin(env, user);
    const second = await fullLogin(env, user);
    const third = await fullLogin(env, user);
    const fourth = await fullLogin(env, user);
    const status = async (cookie: string) =>
      (await env.routes.me(adminRequest('/api/v1/admin/auth/me', { method: 'GET', cookie })))
        .status;
    expect(await status(first.cookie)).toBe(401);
    expect(await status(second.cookie)).toBe(200);
    expect(await status(third.cookie)).toBe(200);
    expect(await status(fourth.cookie)).toBe(200);
  });

  it('a stale argon2 hash is upgraded on a successful login', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { hash } = await import('@node-rs/argon2');
    const stale = await hash(user.password, { memoryCost: 8192, timeCost: 1, parallelism: 1 });
    await env.handle.db
      .update(staffUsers)
      .set({ passwordHash: stale })
      .where(eq(staffUsers.id, user.id));
    const res = await env.routes.login(loginReq(user.email, user.password));
    expect(res.status).toBe(200);
    const [row] = await env.handle.db
      .select({ h: staffUsers.passwordHash })
      .from(staffUsers)
      .where(eq(staffUsers.id, user.id));
    expect(row?.h).toContain('$argon2id$v=19$m=19456,t=2,p=1$');
  });

  it('rejects unknown fields, bad JSON shapes and wrong origins before any work', async () => {
    const user = await createStaff(env);
    const extra = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: user.password, role: 'Owner' },
      }),
    );
    expect(extra.status).toBe(422);
    const badOrigin = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: user.password },
        headers: { origin: 'https://magara.example' },
      }),
    );
    expect(badOrigin.status).toBe(403);
    expect((await problemOf(badOrigin)).type).toMatch(/csrf-rejected$/);
    // The storefront host never serves the admin API (ADR-016).
    const wrongHost = await env.routes.login(
      adminRequest('/api/v1/admin/auth/login', {
        body: { email: user.email, password: user.password },
        headers: { host: 'magara.example' },
      }),
    );
    expect(wrongHost.status).toBe(404);
    const sessions = await env.handle.db
      .select({ id: staffSessions.id })
      .from(staffSessions)
      .where(eq(staffSessions.staffUserId, user.id));
    expect(sessions).toHaveLength(0);
  });
});

describe('never logs or returns secrets', () => {
  it('log lines of an auth round trip contain no password, token, code or cookie value', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const { cookie, recoveryCodes } = await fullLogin(env, user);
    const blob = JSON.stringify(env.lines());
    expect(blob).not.toContain(user.password);
    expect(blob).not.toContain(cookie.split('=')[1]!);
    expect(blob).not.toContain(user.email);
    for (const c of recoveryCodes!) expect(blob).not.toContain(c);
    expect(blob.toLowerCase()).not.toContain('set-cookie');
  });
});
