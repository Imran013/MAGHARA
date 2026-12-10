import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { auditLog, customers } from '@/db/schema';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerEmail,
  customerRequest,
  mailToken,
  registerBodyFor,
  registerAndVerifyToken,
  type CustomerEnv,
} from '../../helpers/customer';

/**
 * Customer auth against real PostgreSQL 18 as the runtime role `mg_app` (npm run test:pg sets
 * TEST_APP_DATABASE_URL). Proves what PGlite cannot: the app role's privileges for every statement
 * the module issues, bytea/citext round trips, and that uniqueness and single-use tokens hold
 * under real concurrent connections.
 */
const url = process.env.TEST_APP_DATABASE_URL;
if (url && !new URL(url).pathname.replace(/^\//, '').endsWith('_test')) {
  throw new Error('TEST_APP_DATABASE_URL must point at a database whose name ends with _test.');
}

describe.skipIf(!url)('customer auth on PostgreSQL 18 as mg_app', () => {
  let handle: DbHandle;
  let env: CustomerEnv;
  beforeAll(async () => {
    handle = await createDb(url!, { poolMax: 12 });
    env = await createCustomerEnv(undefined, handle);
  });
  afterAll(async () => {
    await env.close();
  });

  const register = (email: string) =>
    env.routes.register(customerRequest('/api/v1/auth/register', { body: registerBodyFor(email) }));

  it('registers, verifies, signs in, reads /me and logs out with the app role', async () => {
    const email = customerEmail();
    const token = await registerAndVerifyToken(env, email);
    const verify = await env.routes.verifyEmail(
      customerRequest('/api/v1/auth/verify-email', { body: { token } }),
    );
    expect(verify.status).toBe(200);
    const login = await env.routes.login(
      customerRequest('/api/v1/auth/login', { body: { email, password: CUSTOMER_PASSWORD } }),
    );
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie')!.split(';', 1)[0]!;
    const me = await env.routes.me(customerRequest('/api/v1/auth/me', { method: 'GET', cookie }));
    expect(((await me.json()) as { emailVerified: boolean }).emailVerified).toBe(true);
    expect(
      (await env.routes.logout(customerRequest('/api/v1/auth/logout', { cookie }))).status,
    ).toBe(204);
    expect(
      (await env.routes.me(customerRequest('/api/v1/auth/me', { method: 'GET', cookie }))).status,
    ).toBe(401);
    const audits = await env.handle.db
      .select({ action: auditLog.action })
      .from(auditLog)
      .where(eq(auditLog.actorType, 'customer'));
    expect(audits.map((a) => a.action)).toContain('auth.customer.login.ok');
  });

  it('concurrent registrations of one address create exactly one account, all answer 202', async () => {
    // Three requests: the argon2 concurrency cap is 4 (SEC-24), keep headroom.
    const email = customerEmail();
    const results = await Promise.all(Array.from({ length: 3 }, () => register(email)));
    expect(results.map((r) => r.status)).toEqual(Array(3).fill(202));
    const rows = await env.handle.db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.email, email));
    expect(rows).toHaveLength(1);
  });

  it('concurrent verification of one token succeeds exactly once', async () => {
    const email = customerEmail();
    await register(email);
    const token = await mailToken(env, email);
    const verify = () =>
      env.routes.verifyEmail(customerRequest('/api/v1/auth/verify-email', { body: { token } }));
    const results = await Promise.all(Array.from({ length: 5 }, verify));
    // One request consumes the token; the others see the neutral already-verified state.
    expect(results.filter((r) => r.status === 200)).toHaveLength(5);
    const bodies = (await Promise.all(results.map((r) => r.json()))) as {
      alreadyVerified: boolean;
    }[];
    expect(bodies.filter((b) => !b.alreadyVerified)).toHaveLength(1);
  });

  it('concurrent password-reset confirmations consume the token exactly once', async () => {
    const email = customerEmail();
    await registerAndVerifyToken(env, email);
    await env.routes.passwordReset(
      customerRequest('/api/v1/auth/password-reset', { body: { email } }),
    );
    const deadline = Date.now() + 3000;
    let token = '';
    while (Date.now() < deadline && token === '') {
      const mail = env.mail.sent.find((m) => m.to === email && m.subject.includes('şifrənin'));
      if (mail) token = /#t=([A-Z2-7]+)/.exec(mail.text)?.[1] ?? '';
      else await new Promise((r) => setTimeout(r, 10));
    }
    expect(token).not.toBe('');
    const confirm = (pw: string) =>
      env.routes.passwordResetConfirm(
        customerRequest('/api/v1/auth/password-reset/confirm', {
          body: { token, newPassword: pw },
        }),
      );
    const results = await Promise.all([
      confirm('first contender passphrase 4412'),
      confirm('second contender passphrase 9023'),
      confirm('third contender passphrase 7781'),
    ]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 422)).toHaveLength(2);
  });
});
