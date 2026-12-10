import { eq } from 'drizzle-orm';
import * as argon2 from '@node-rs/argon2';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auditLog, customerSessions, customers, rateLimits } from '@/db/schema';
import { sha256 } from '@/server/shared';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerEmail,
  customerRequest,
  registerAndVerifyToken,
  signedInCustomer,
  type CustomerEnv,
} from '../../helpers/customer';
import { problemOf } from '../../helpers/staff';

vi.mock('@node-rs/argon2', async (importOriginal) => {
  const actual = await importOriginal<typeof argon2>();
  return { ...actual, verify: vi.fn(actual.verify) };
});

let env: CustomerEnv;
beforeAll(async () => {
  env = await createCustomerEnv();
});
afterAll(async () => {
  await env.close();
});

const day = 24 * 3600_000;
const login = (email: string, password: string, extra: { cookie?: string; ip?: string } = {}) =>
  env.routes.login(customerRequest('/api/v1/auth/login', { body: { email, password }, ...extra }));
const me = (cookie?: string) =>
  env.routes.me(
    customerRequest('/api/v1/auth/me', { method: 'GET', ...(cookie ? { cookie } : {}) }),
  );
const tokenOf = (cookie: string) => cookie.split('=')[1]!;
const sessionRow = async (cookie: string) => {
  const [row] = await env.handle.db
    .select()
    .from(customerSessions)
    .where(eq(customerSessions.tokenHash, sha256(tokenOf(cookie))));
  return row;
};

describe('login', () => {
  it('sets a __Host- session cookie with the required attributes and stores only a hash', async () => {
    const email = customerEmail();
    await registerAndVerifyToken(env, email);
    const res = await login(email.toUpperCase(), CUSTOMER_PASSWORD);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    const header = res.headers.get('set-cookie')!;
    expect(header).toMatch(/^__Host-mg_session=[A-Z2-7]{52}; /);
    expect(header).toContain('Path=/');
    expect(header).toContain('Secure');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    expect(header).not.toMatch(/Domain=/i);
    expect(header).toContain(`Max-Age=${90 * 86400}`);
    const cookie = header.split(';', 1)[0]!;
    const row = await sessionRow(cookie);
    expect(row!.expiresAt.getTime() - env.clock.now.getTime()).toBe(30 * day);
    expect(row!.absoluteExpiresAt.getTime() - env.clock.now.getTime()).toBe(90 * day);
    expect(row?.ipPrefix).toMatch(/\.0\/24$/);
    const raw = await env.handle.db.select().from(customerSessions);
    expect(JSON.stringify(raw)).not.toContain(tokenOf(cookie));
  });

  it('lets an unverified customer sign in and reports the state in /me without secrets', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const res = await me(cookie);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ email, emailVerified: false, marketingConsent: false });
    expect(JSON.stringify(body)).not.toMatch(/argon2|passwordHash|tokenHash/i);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });

  it('answers wrong password, unknown email and disabled account identically', async () => {
    const real = customerEmail();
    await registerAndVerifyToken(env, real);
    const disabled = customerEmail();
    await registerAndVerifyToken(env, disabled);
    await env.handle.db
      .update(customers)
      .set({ status: 'disabled' })
      .where(eq(customers.email, disabled));
    const bodies: string[] = [];
    for (const [email, password] of [
      [real, 'wrong password here'],
      [customerEmail('ghost'), CUSTOMER_PASSWORD],
      [disabled, CUSTOMER_PASSWORD],
    ] as const) {
      const res = await login(email, password);
      expect(res.status).toBe(401);
      expect(res.headers.get('set-cookie')).toBeNull();
      const p = await problemOf(res);
      bodies.push(JSON.stringify({ ...p, requestId: 'x' }));
    }
    expect(new Set(bodies.map((b) => b.replace(/"instance":"[^"]*"/, ''))).size).toBe(1);
  });

  it('hashes exactly once for an unknown, a disabled and a known account (same work, 401 each)', async () => {
    const real = customerEmail();
    await registerAndVerifyToken(env, real);
    const disabled = customerEmail();
    await registerAndVerifyToken(env, disabled);
    await env.handle.db
      .update(customers)
      .set({ status: 'disabled' })
      .where(eq(customers.email, disabled));
    const spy = vi.mocked(argon2.verify);
    const once = async (email: string) => {
      spy.mockClear();
      const res = await login(email, 'definitely wrong password');
      expect(res.status).toBe(401); // a 429/503 would skip or change the work being compared
      return spy.mock.calls.length;
    };
    expect(await once(customerEmail('ghost'))).toBe(1);
    expect(await once(real)).toBe(1);
    expect(await once(disabled)).toBe(1);
  });

  it('counts failures across accounts and writes one failure-spike event past 50 per minute', async () => {
    const spikes = () =>
      env.handle.db
        .select()
        .from(auditLog)
        .where(eq(auditLog.action, 'auth.customer.login.failure_spike'));
    env.clock.advance(120_000);
    const before = (await spikes()).length;
    for (let i = 0; i < 50; i++) {
      expect((await login(customerEmail('stuff'), 'not a password')).status).toBe(401);
    }
    expect(await spikes()).toHaveLength(before);
    await login(customerEmail('stuff'), 'not a password');
    await login(customerEmail('stuff'), 'not a password');
    const rows = await spikes();
    expect(rows).toHaveLength(before + 1);
    expect(JSON.stringify(rows.at(-1)?.metadata)).not.toContain('@');
  }, 60_000);

  it('rotates: a presented session is revoked on login and the new token differs', async () => {
    const first = await signedInCustomer(env);
    const res = await login(first.email, CUSTOMER_PASSWORD, { cookie: first.cookie });
    const second = res.headers.get('set-cookie')!.split(';', 1)[0]!;
    expect(second).not.toBe(first.cookie);
    expect((await sessionRow(first.cookie))?.revokedAt).not.toBeNull();
    expect((await me(first.cookie)).status).toBe(401);
    expect((await me(second)).status).toBe(200);
  });

  it('never adopts an attacker-chosen cookie value', async () => {
    const email = customerEmail();
    await registerAndVerifyToken(env, email);
    const fixed = '__Host-mg_session=ATTACKERCHOSENVALUEATTACKERCHOSENVALUE2222';
    const res = await login(email, CUSTOMER_PASSWORD, { cookie: fixed });
    expect(res.headers.get('set-cookie')).not.toContain('ATTACKERCHOSEN');
    expect((await me(fixed)).status).toBe(401);
  });

  it('limits login to 10/min per IP', async () => {
    const ip = '198.51.100.20';
    const codes: number[] = [];
    for (let i = 0; i < 11; i++)
      codes.push((await login(customerEmail('ip'), 'whatever pass', { ip })).status);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    const res = await login(customerEmail('ip'), 'whatever pass', { ip });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).not.toBeNull();
  });

  it('upgrades an outdated password hash on successful login', async () => {
    const email = customerEmail();
    await registerAndVerifyToken(env, email);
    const [row] = await env.handle.db.select().from(customers).where(eq(customers.email, email));
    const { hash } = await import('@node-rs/argon2');
    const weak = await hash(CUSTOMER_PASSWORD, { memoryCost: 8192, timeCost: 1, parallelism: 1 });
    await env.handle.db
      .update(customers)
      .set({ passwordHash: weak })
      .where(eq(customers.id, row!.id));
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(200);
    const [after] = await env.handle.db.select().from(customers).where(eq(customers.id, row!.id));
    expect(after?.passwordHash).toContain('m=19456,t=2,p=1');
  });
});

describe('lockout (5 failures / 15 min)', () => {
  it('locks the email after five failures, identically for an unknown address, and unlocks after 15 min', async () => {
    const real = customerEmail();
    await registerAndVerifyToken(env, real);
    const ghost = customerEmail('ghost');
    for (const email of [real, ghost]) {
      for (let i = 0; i < 5; i++) expect((await login(email, 'nope nope nope')).status).toBe(401);
    }
    const a = await login(real, CUSTOMER_PASSWORD); // correct password, still locked
    const b = await login(ghost, CUSTOMER_PASSWORD);
    for (const res of [a, b]) {
      expect(res.status).toBe(429);
      expect((await problemOf(res)).type).toMatch(/\/problems\/account-locked$/);
      expect(res.headers.get('set-cookie')).toBeNull();
    }
    expect(a.headers.get('retry-after')).toBe(b.headers.get('retry-after'));
    const locked = await env.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'auth.customer.login.locked'));
    expect(locked.length).toBeGreaterThanOrEqual(2);
    env.clock.advance(15 * 60_000 + 1000);
    expect((await login(real, CUSTOMER_PASSWORD)).status).toBe(200);
  });

  it('a successful login clears the failure counter', async () => {
    const email = customerEmail();
    await registerAndVerifyToken(env, email);
    for (let i = 0; i < 4; i++) await login(email, 'nope nope nope');
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await login(email, 'nope nope nope')).status).toBe(401);
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(200);
  });

  it('writes failures to the audit trail with an email pseudonym, never the address', async () => {
    const email = customerEmail('audited');
    await login(email, 'nope nope nope');
    const rows = await env.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'auth.customer.login.failed'));
    const text = JSON.stringify(rows);
    expect(text).not.toContain(email);
    expect(text).toMatch(/"emailRef":"h:[0-9a-f]{16}"/);
    const keys = await env.handle.db.select({ key: rateLimits.key }).from(rateLimits);
    expect(JSON.stringify(keys)).not.toContain(email);
  });
});

describe('logout and session expiry', () => {
  it('logout revokes server-side, clears the cookie with identical attributes and is idempotent', async () => {
    const { cookie } = await signedInCustomer(env);
    const res = await env.routes.logout(customerRequest('/api/v1/auth/logout', { cookie }));
    expect(res.status).toBe(204);
    expect(res.headers.get('set-cookie')).toBe(
      '__Host-mg_session=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Lax',
    );
    expect((await sessionRow(cookie))?.revokedAt).not.toBeNull();
    expect((await me(cookie)).status).toBe(401); // the old cookie is dead even if replayed
    const again = await env.routes.logout(customerRequest('/api/v1/auth/logout', { cookie }));
    expect(again.status).toBe(204);
    const none = await env.routes.logout(customerRequest('/api/v1/auth/logout'));
    expect(none.status).toBe(204);
    expect(none.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('logout-all revokes every session of that customer only', async () => {
    const a = await signedInCustomer(env);
    const second = await login(a.email, CUSTOMER_PASSWORD);
    const secondCookie = second.headers.get('set-cookie')!.split(';', 1)[0]!;
    const other = await signedInCustomer(env);
    expect((await env.routes.logoutAll(customerRequest('/api/v1/auth/logout-all'))).status).toBe(
      401,
    );
    const res = await env.routes.logoutAll(
      customerRequest('/api/v1/auth/logout-all', { cookie: secondCookie }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await me(a.cookie)).status).toBe(401);
    expect((await me(secondCookie)).status).toBe(401);
    expect((await me(other.cookie)).status).toBe(200);
  });

  it('me needs a session; garbage and cross-realm cookies are rejected', async () => {
    expect((await me()).status).toBe(401);
    expect((await me('__Host-mg_session=garbage')).status).toBe(401);
    expect((await me('__Host-mg_staff=garbage')).status).toBe(401);
  });

  it('expires after 30 days idle, slides once less than 15 days remain, never past 90 days', async () => {
    const { cookie } = await signedInCustomer(env);
    const created = await sessionRow(cookie);
    env.clock.advance(10 * day);
    expect((await me(cookie)).status).toBe(200);
    expect((await sessionRow(cookie))?.expiresAt).toEqual(created?.expiresAt); // > 15 d left: not renewed
    env.clock.advance(20 * day); // day 30 of an expiry at day 30
    expect((await me(cookie)).status).toBe(401);

    const fresh = await signedInCustomer(env);
    const start = env.clock.now.getTime();
    for (let i = 0; i < 4; i++) {
      env.clock.advance(20 * day); // day 20, 40, 60, 80: each visit renews inside the last 15 d
      expect((await me(fresh.cookie)).status).toBe(200);
    }
    const row = await sessionRow(fresh.cookie);
    expect(row?.expiresAt.getTime()).toBeLessThanOrEqual(start + 90 * day);
    env.clock.advance(11 * day); // day 91
    expect((await me(fresh.cookie)).status).toBe(401);
  });

  it('a disabled account loses its session on the next request', async () => {
    const { cookie, email } = await signedInCustomer(env);
    await env.handle.db
      .update(customers)
      .set({ status: 'disabled' })
      .where(eq(customers.email, email));
    expect((await me(cookie)).status).toBe(401);
  });
});
