import { and, eq, like } from 'drizzle-orm';
import * as argon2 from '@node-rs/argon2';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auditLog, rateLimits, staffSessions, staffUsers } from '@/db/schema';
import { emailLockId } from '@/server/staff/tokens';
import {
  adminRequest,
  cookieOf,
  createStaff,
  createStaffEnv,
  currentCode,
  fullLogin,
  problemOf,
  uniqueEmail,
  type StaffEnv,
} from '../../helpers/staff';

vi.mock('@node-rs/argon2', async (importOriginal) => {
  const actual = await importOriginal<typeof argon2>();
  return { ...actual, verify: vi.fn(actual.verify) };
});

let env: StaffEnv;
beforeAll(async () => {
  env = await createStaffEnv();
});
afterAll(async () => {
  await env.close();
});

const login = (email: string, password: string, ip?: string) =>
  env.routes.login(
    adminRequest('/api/v1/admin/auth/login', { body: { email, password }, ...(ip ? { ip } : {}) }),
  );

describe('email-keyed lockout: 5 failures in 15 minutes lock for 15 minutes', () => {
  it('locks an existing account, rejects even the correct password, then unlocks on time', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    for (let i = 0; i < 5; i++) {
      const res = await login(user.email, 'wrong password here');
      expect(res.status).toBe(401);
    }
    const locked = await login(user.email, user.password);
    expect(locked.status).toBe(429);
    expect((await problemOf(locked)).type).toMatch(/\/problems\/account-locked$/);
    expect(Number(locked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(Number(locked.headers.get('retry-after'))).toBeLessThanOrEqual(900);

    const audit = await env.handle.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.actorId, user.id));
    expect(audit.filter((a) => a.action === 'auth.staff.login.locked')).toHaveLength(1);
    expect(audit.filter((a) => a.action === 'auth.staff.login.failed')).toHaveLength(5);

    env.clock.advance(14 * 60_000);
    expect((await login(user.email, user.password)).status).toBe(429);
    env.clock.advance(61_000);
    expect((await login(user.email, user.password)).status).toBe(200);
  });

  it('behaves identically for an email that has no account', async () => {
    const ghost = uniqueEmail('ghost');
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) statuses.push((await login(ghost, 'wrong password here')).status);
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429]);
    const locked = await login(ghost, 'wrong password here');
    expect((await problemOf(locked)).type).toMatch(/account-locked$/);
  });

  it('is keyed by the normalised email: case and surrounding spaces do not escape it', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    for (let i = 0; i < 5; i++) await login(user.email.toUpperCase(), 'wrong password here');
    expect((await login(` ${user.email} `, user.password)).status).toBe(429);
  });

  it('a successful login clears the failure counter', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    for (let i = 0; i < 4; i++) await login(user.email, 'wrong password here');
    expect((await login(user.email, user.password)).status).toBe(200);
    for (let i = 0; i < 4; i++) {
      expect((await login(user.email, 'wrong password here')).status).toBe(401);
    }
  });

  it('stores only a hash of the email as the lock key', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    await login(user.email, 'wrong password here');
    const rows = await env.handle.db
      .select({ key: rateLimits.key })
      .from(rateLimits)
      .where(like(rateLimits.key, 'login-fail:staff:%'));
    expect(rows.some((r) => r.key === `login-fail:staff:${emailLockId(user.email)}`)).toBe(true);
    expect(rows.some((r) => r.key.includes(user.email))).toBe(false);
  });

  it('5 failed second-factor attempts lock the email and kill the partial session', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    await fullLogin(env, user);
    env.clock.advance(60_000);
    const partial = cookieOf(await login(user.email, user.password))!;
    for (let i = 0; i < 5; i++) {
      const res = await env.routes.totp(
        adminRequest('/api/v1/admin/auth/totp', { body: { code: '000000' }, cookie: partial }),
      );
      expect(res.status).toBe(401);
    }
    // The partial session is dead and the email is locked: the right code no longer helps.
    const right = await env.routes.totp(
      adminRequest('/api/v1/admin/auth/totp', {
        body: { code: await currentCode(env, user.id, 1) },
        cookie: partial,
      }),
    );
    expect(right.status).toBe(401);
    expect((await login(user.email, user.password)).status).toBe(429);
    const live = await env.handle.db
      .select({ revokedAt: staffSessions.revokedAt, tf: staffSessions.twoFactorVerifiedAt })
      .from(staffSessions)
      .where(and(eq(staffSessions.staffUserId, user.id)));
    expect(live.filter((s) => s.tf === null).every((s) => s.revokedAt !== null)).toBe(true);
  });
});

describe('per-IP limit: 5 requests per minute', () => {
  it('answers 429 with Retry-After on the 6th request from one IP, and resets next window', async () => {
    const ip = '203.0.113.50';
    const user = await createStaff(env);
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) {
      // distinct emails: the per-IP limit, not the email lock, must be what trips
      codes.push((await login(uniqueEmail('ip'), 'wrong password here', ip)).status);
    }
    expect(codes).toEqual([401, 401, 401, 401, 401, 429]);
    const sixth = await login(user.email, user.password, ip);
    expect(sixth.status).toBe(429);
    expect((await problemOf(sixth)).type).toMatch(/rate-limited$/);
    expect(Number(sixth.headers.get('retry-after'))).toBeGreaterThan(0);
    env.clock.advance(61_000);
    expect((await login(user.email, user.password, ip)).status).toBe(200);
  });
});

describe('enumeration safety (SEC-25, SEC-38)', () => {
  const strip = async (res: Response) => {
    const body = (await res.json()) as Record<string, unknown>;
    delete body.requestId;
    return {
      status: res.status,
      body,
      ct: res.headers.get('content-type'),
      cookie: res.headers.get('set-cookie'),
    };
  };

  it('unknown, wrong-password, invited and disabled accounts get the same response', async () => {
    const active = await createStaff(env, { role: 'Manager' });
    const invited = await createStaff(env, { status: 'invited' });
    const disabled = await createStaff(env, { role: 'Manager', status: 'disabled' });
    const responses = [
      await strip(await login(uniqueEmail('nobody'), 'some password value')),
      await strip(await login(active.email, 'some password value')),
      await strip(await login(invited.email, 'some password value')),
      await strip(await login(disabled.email, disabled.password)),
    ];
    for (const r of responses) expect(r).toEqual(responses[0]);
    expect(responses[0]?.status).toBe(401);
    expect(responses[0]?.cookie).toBeNull();
  });

  it('hashes exactly once for an unknown and for a known account (401 each)', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    const spy = vi.mocked(argon2.verify);
    const once = async (email: string) => {
      spy.mockClear();
      expect((await login(email, 'some password value')).status).toBe(401);
      return spy.mock.calls.length;
    };
    expect(await once(uniqueEmail('nobody'))).toBe(1);
    expect(await once(user.email)).toBe(1);
  });

  it('counts failures across accounts and writes one failure-spike event past 50 per minute', async () => {
    const spikes = () =>
      env.handle.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'auth.staff.login.failure_spike'));
    env.clock.advance(120_000);
    const before = (await spikes()).length;
    for (let i = 0; i < 50; i++) {
      expect((await login(uniqueEmail('stuff'), 'not a password')).status).toBe(401);
    }
    expect(await spikes()).toHaveLength(before);
    await login(uniqueEmail('stuff'), 'not a password');
    await login(uniqueEmail('stuff'), 'not a password');
    expect(await spikes()).toHaveLength(before + 1);
  }, 60_000);

  it('the lock itself reveals nothing: audit rows hold a keyed reference, not the email', async () => {
    const user = await createStaff(env, { role: 'Manager' });
    await login(user.email, 'wrong password here');
    const rows = await env.handle.db
      .select({ metadata: auditLog.metadata })
      .from(auditLog)
      .where(eq(auditLog.actorId, user.id));
    const text = JSON.stringify(rows);
    expect(text).toMatch(/emailRef/);
    expect(text).not.toContain(user.email);
    void staffUsers;
  });
});
