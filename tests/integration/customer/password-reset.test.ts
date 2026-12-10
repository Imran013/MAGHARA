import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auditLog, authTokens, customers } from '@/db/schema';
import { sha256 } from '@/server/shared';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerEmail,
  customerRequest,
  mailToken,
  registerBodyFor,
  signedInCustomer,
  type CustomerEnv,
} from '../../helpers/customer';
import { createStaff, createStaffEnv, problemOf } from '../../helpers/staff';

let env: CustomerEnv;
beforeAll(async () => {
  env = await createCustomerEnv();
});
afterAll(async () => {
  await env.close();
});

const NEW_PASSWORD = 'amber meadow quietly 5127';
const request = (email: string, ip?: string) =>
  env.routes.passwordReset(
    customerRequest('/api/v1/auth/password-reset', { body: { email }, ...(ip ? { ip } : {}) }),
  );
const confirm = (body: Record<string, unknown>) =>
  env.routes.passwordResetConfirm(customerRequest('/api/v1/auth/password-reset/confirm', { body }));
const login = (email: string, password: string) =>
  env.routes.login(customerRequest('/api/v1/auth/login', { body: { email, password } }));
const me = (cookie: string) =>
  env.routes.me(customerRequest('/api/v1/auth/me', { method: 'GET', cookie }));
const sentTo = (email: string) => env.mail.sent.filter((m) => m.to === email);
const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

async function requestToken(email: string): Promise<string> {
  const before = sentTo(email).length;
  expect((await request(email)).status).toBe(202);
  await vi.waitFor(() => expect(sentTo(email).length).toBe(before + 1));
  return mailToken(env, email);
}

describe('password reset request', () => {
  it('answers 202 with identical body and headers for known, unknown and disabled addresses', async () => {
    const active = (await signedInCustomer(env)).email;
    const disabled = (await signedInCustomer(env)).email;
    await env.handle.db
      .update(customers)
      .set({ status: 'disabled' })
      .where(eq(customers.email, disabled));
    const unknown = customerEmail('ghost');
    const seen: string[] = [];
    for (const email of [active, unknown, disabled]) {
      const res = await request(email);
      expect(res.status).toBe(202);
      expect(res.headers.get('set-cookie')).toBeNull();
      seen.push(`${await res.text()}|${[...res.headers.keys()].sort().join(',')}`);
    }
    expect(new Set(seen).size).toBe(1);
    await vi.waitFor(() =>
      expect(sentTo(active).filter((m) => m.subject.includes('şifrənin'))).toHaveLength(1),
    );
    await settle();
    expect(sentTo(unknown)).toHaveLength(0);
    expect(sentTo(disabled).filter((m) => m.subject.includes('şifrənin'))).toHaveLength(0);
  });

  it('stores a 1 h hashed token; a new request voids the earlier one', async () => {
    const { email } = await signedInCustomer(env);
    const first = await requestToken(email);
    const second = await requestToken(email);
    expect(second).not.toBe(first);
    const rows = await env.handle.db
      .select()
      .from(authTokens)
      .where(eq(authTokens.tokenHash, sha256(second)));
    expect(rows[0]?.purpose).toBe('password_reset');
    expect(rows[0]!.expiresAt.getTime() - rows[0]!.createdAt.getTime()).toBe(3600_000);
    expect(JSON.stringify(await env.handle.db.select().from(authTokens))).not.toContain(second);
    expect((await confirm({ token: first, newPassword: NEW_PASSWORD })).status).toBe(422);
    expect((await confirm({ token: second, newPassword: NEW_PASSWORD })).status).toBe(200);
  });

  it('is limited to 5/hour per IP and per email, existing or not', async () => {
    const ip = '203.0.113.77';
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await request(customerEmail('ghost'), ip)).status);
    expect(codes).toEqual([202, 202, 202, 202, 202, 429]);
    const email = customerEmail('ghost');
    const perEmail: number[] = [];
    for (let i = 0; i < 6; i++) perEmail.push((await request(email)).status);
    expect(perEmail).toEqual([202, 202, 202, 202, 202, 429]);
  });
});

describe('password reset confirm', () => {
  it('replaces the password, revokes every session, does not sign in, notifies, audits', async () => {
    const a = await signedInCustomer(env);
    const second = await login(a.email, CUSTOMER_PASSWORD);
    const secondCookie = second.headers.get('set-cookie')!.split(';', 1)[0]!;
    const token = await requestToken(a.email);
    const res = await confirm({ token, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await me(a.cookie)).status).toBe(401);
    expect((await me(secondCookie)).status).toBe(401);
    expect((await login(a.email, CUSTOMER_PASSWORD)).status).toBe(401);
    expect((await login(a.email, NEW_PASSWORD)).status).toBe(200);
    await vi.waitFor(() =>
      expect(sentTo(a.email).some((m) => m.subject.includes('dəyişdirildi'))).toBe(true),
    );
    const [row] = await env.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, 'auth.customer.password_reset.completed'));
    expect(row).toBeDefined();
    expect(JSON.stringify(row)).not.toContain(NEW_PASSWORD);
  });

  it('token is single use, expires after 1 h and is rejected for other purposes', async () => {
    const { email } = await signedInCustomer(env);
    const token = await requestToken(email);
    expect((await confirm({ token, newPassword: NEW_PASSWORD })).status).toBe(200);
    const replay = await confirm({ token, newPassword: 'another quiet passphrase 8812' });
    expect(replay.status).toBe(422);
    expect((await problemOf(replay)).errors?.[0]).toMatchObject({
      pointer: '/body/token',
      code: 'invalid_token',
    });

    const late = await requestToken(email);
    env.clock.advance(3600_000 + 1000);
    expect((await confirm({ token: late, newPassword: NEW_PASSWORD })).status).toBe(422);

    // A verification token cannot reset a password.
    const [row] = await env.handle.db.select().from(customers).where(eq(customers.email, email));
    const mixed = 'MIXEDPURPOSETOKENMIXEDPURPOSETOKENMIXEDPURPOSE2';
    await env.handle.db.insert(authTokens).values({
      purpose: 'email_verify',
      tokenHash: sha256(mixed),
      customerId: row!.id,
      createdAt: env.clock.now,
      expiresAt: new Date(env.clock.now.getTime() + 3600_000),
    });
    expect((await confirm({ token: mixed, newPassword: NEW_PASSWORD })).status).toBe(422);
  });

  it('a staff operator reset token cannot reset a customer password', async () => {
    const { email } = await signedInCustomer(env);
    const staff = await createStaff(await createStaffEnv(undefined, env.handle), {
      role: 'Support',
    });
    const op = `OP-${'F'.repeat(52)}`;
    await env.handle.db.insert(authTokens).values({
      purpose: 'operator_password_reset',
      tokenHash: sha256(op),
      staffUserId: staff.id,
      createdAt: env.clock.now,
      expiresAt: new Date(env.clock.now.getTime() + 3600_000),
    });
    expect((await confirm({ token: op, newPassword: NEW_PASSWORD })).status).toBe(422);
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(200);
  });

  it('a policy failure keeps the token usable and reports the password field', async () => {
    const { email } = await signedInCustomer(env);
    const token = await requestToken(email);
    for (const [pw, code] of [
      ['password1234', 'too_common'],
      [`${email.split('@')[0]}-12345`, 'context_word'],
    ] as const) {
      const res = await confirm({ token, newPassword: pw });
      expect(res.status).toBe(422);
      expect((await problemOf(res)).errors?.[0]).toMatchObject({
        pointer: '/body/newPassword',
        code,
      });
    }
    expect((await confirm({ token, newPassword: 'short' })).status).toBe(422);
    expect((await confirm({ token, newPassword: NEW_PASSWORD })).status).toBe(200);
  });

  it('lets only one of two concurrent confirmations win', async () => {
    const { email } = await signedInCustomer(env);
    const token = await requestToken(email);
    const results = await Promise.all([
      confirm({ token, newPassword: NEW_PASSWORD }),
      confirm({ token, newPassword: 'second contender passphrase 66' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
  });

  it('a locked account can still request and complete a reset; completion clears the lock', async () => {
    const { email } = await signedInCustomer(env);
    for (let i = 0; i < 5; i++) await login(email, 'nope nope nope');
    const locked = await login(email, CUSTOMER_PASSWORD);
    expect(locked.status).toBe(429);

    const token = await requestToken(email); // the lock does not block the request
    expect((await confirm({ token, newPassword: NEW_PASSWORD })).status).toBe(200); // nor the confirm
    const ok = await login(email, NEW_PASSWORD);
    expect(ok.status).toBe(200); // lock cleared without waiting 15 minutes
    expect(
      await env.handle.db
        .select({ id: auditLog.id })
        .from(auditLog)
        .where(and(eq(auditLog.action, 'auth.customer.login.locked'))),
    ).not.toHaveLength(0);
  });

  it('rejects unknown tokens and unknown body fields', async () => {
    expect((await confirm({ token: 'Z'.repeat(52), newPassword: NEW_PASSWORD })).status).toBe(422);
    expect(
      (await confirm({ token: 'Z'.repeat(52), newPassword: NEW_PASSWORD, extra: 1 })).status,
    ).toBe(422);
  });
});

describe('mail greeting', () => {
  it('never greets an unverified account by its stored name (account-exists, reset, changed)', async () => {
    const { email } = await signedInCustomer(env); // registered, never verified
    await env.handle.db
      .update(customers)
      .set({ fullName: 'evil.example' })
      .where(eq(customers.email, email));
    const reg = await env.routes.register(
      customerRequest('/api/v1/auth/register', { body: registerBodyFor(email) }),
    );
    expect(reg.status).toBe(202);
    await vi.waitFor(() =>
      expect(sentTo(email).some((m) => m.subject.includes('qeydiyyat cəhdi'))).toBe(true),
    );
    const token = await requestToken(email);
    expect((await confirm({ token, newPassword: NEW_PASSWORD })).status).toBe(200);
    await vi.waitFor(() =>
      expect(sentTo(email).some((m) => m.subject.includes('dəyişdirildi'))).toBe(true),
    );
    const mails = sentTo(email);
    expect(mails.length).toBeGreaterThanOrEqual(3);
    for (const m of mails) {
      expect(m.text).not.toContain('evil.example');
      expect(m.text).toMatch(/^(Salam|Hello),\n/);
    }
  });
});
