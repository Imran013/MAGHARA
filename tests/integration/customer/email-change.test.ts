import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, authTokens, customers } from '@/db/schema';
import { createAccountRoutes } from '@/server/customer-api';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerEmail,
  customerRequest,
  mailToken,
  signedInCustomer,
  type CustomerEnv,
} from '../../helpers/customer';
import { problemOf } from '../../helpers/staff';

let env: CustomerEnv;
let account: ReturnType<typeof createAccountRoutes>;
beforeAll(async () => {
  env = await createCustomerEnv();
  account = createAccountRoutes({ deps: env.deps, mailer: env.mail.mailer });
});
afterAll(async () => {
  await env.close();
});

const start = (cookie: string, newEmail: string, password = CUSTOMER_PASSWORD) =>
  account.emailChange(
    customerRequest('/api/v1/account/email-change', {
      body: { newEmail, currentPassword: password },
      cookie,
    }),
  );
const confirm = (token: string) =>
  env.routes.emailChangeConfirm(
    customerRequest('/api/v1/auth/email-change/confirm', { body: { token } }),
  );
const me = (cookie: string) =>
  env.routes.me(customerRequest('/api/v1/auth/me', { method: 'GET', cookie }));
const idOf = async (email: string) =>
  (
    await env.handle.db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.email, email))
  )[0]!.id;
const mailsTo = (to: string) => env.mail.sent.filter((m) => m.to === to);

describe('email change', () => {
  it('declares both routes', () => {
    expect(account.emailChange.meta.auth).toBe('customer');
    expect(env.routes.emailChangeConfirm.meta.auth).toBe('public');
  });

  it('requires a session and the right password', async () => {
    expect((await start('', customerEmail())).status).toBe(401);
    const { cookie, email } = await signedInCustomer(env);
    const target = customerEmail('fresh');
    const res = await start(cookie, target, 'wrong password here');
    expect(res.status).toBe(422);
    expect(JSON.stringify(await problemOf(res))).toContain('/body/currentPassword');
    expect(mailsTo(target)).toHaveLength(0);
    const id = await idOf(email);
    const rows = await env.handle.db.select().from(authTokens).where(eq(authTokens.customerId, id));
    expect(rows.filter((r) => r.purpose === 'email_change')).toHaveLength(0);
  });

  it('changes the email end to end, revokes sessions, audits without the address', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const other = await env.routes.login(
      customerRequest('/api/v1/auth/login', { body: { email, password: CUSTOMER_PASSWORD } }),
    );
    const otherCookie = other.headers.get('set-cookie')?.split(';', 1)[0] ?? '';
    const target = customerEmail('moved');
    const res = await start(cookie, target);
    expect(res.status).toBe(202);
    const token = await mailToken(env, target);
    expect(mailsTo(email).at(-1)?.text).not.toContain(target);

    expect((await confirm(token)).status).toBe(200);
    expect((await me(cookie)).status).toBe(401);
    expect((await me(otherCookie)).status).toBe(401);
    const id = await idOf(target);
    const [row] = await env.handle.db.select().from(customers).where(eq(customers.id, id));
    expect(row?.emailVerifiedAt).not.toBeNull();
    expect(
      (
        await env.routes.login(
          customerRequest('/api/v1/auth/login', {
            body: { email: target, password: CUSTOMER_PASSWORD },
          }),
        )
      ).status,
    ).toBe(200);
    expect(
      mailsTo(email).some(
        (m) => m.subject.includes('changed') || m.subject.includes('dəyişdirildi'),
      ),
    ).toBe(true);

    const audit = await env.handle.db.select().from(auditLog).where(eq(auditLog.entityId, id));
    const changed = audit.filter((a) => a.action === 'account.email.changed');
    expect(changed).toHaveLength(1);
    expect(JSON.stringify(audit)).not.toContain(target);
    expect(JSON.stringify(audit)).not.toContain(email);
  });

  it('answers the same for a taken address and mints no token', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const taken = (await signedInCustomer(env)).email;
    const free = await start(cookie, customerEmail('free'));
    const dup = await start(cookie, taken);
    const same = await start(cookie, email);
    expect([free.status, dup.status, same.status]).toEqual([202, 202, 202]);
    expect(await dup.json()).toEqual(await free.clone().json());
    const id = await idOf(email);
    const tokens = await env.handle.db
      .select()
      .from(authTokens)
      .where(eq(authTokens.customerId, id));
    expect(tokens.filter((t) => t.purpose === 'email_change')).toHaveLength(1);
    expect(mailsTo(taken).some((m) => /#t=/.test(m.text) && m.subject.includes('confirm'))).toBe(
      false,
    );
  });

  it('is single use and a new request supersedes the old token', async () => {
    const { cookie } = await signedInCustomer(env);
    const first = customerEmail('first');
    const second = customerEmail('second');
    await start(cookie, first);
    const firstToken = await mailToken(env, first);
    await start(cookie, second);
    const secondToken = await mailToken(env, second);
    expect((await confirm(firstToken)).status).toBe(422);
    expect((await confirm(secondToken)).status).toBe(200);
    expect((await confirm(secondToken)).status).toBe(422);
  });

  it('rejects expired, unknown and other-purpose tokens', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const target = customerEmail('late');
    await start(cookie, target);
    const token = await mailToken(env, target);
    const verifyToken = await mailToken(env, email, 0);
    expect((await confirm(verifyToken)).status).toBe(422);
    expect((await confirm('X'.repeat(32))).status).toBe(422);
    env.clock.advance(24 * 60 * 60_000 + 1000);
    expect((await confirm(token)).status).toBe(422);
  });

  it('fails when the address was taken after the request', async () => {
    const { cookie } = await signedInCustomer(env);
    const target = customerEmail('race');
    await start(cookie, target);
    const token = await mailToken(env, target);
    await signedInCustomer(env, { email: target });
    const res = await confirm(token);
    expect(res.status).toBe(422);
    expect((await me(cookie)).status).toBe(200);
  });

  it('voids a pending password reset token mailed to the old address', async () => {
    const { cookie, email } = await signedInCustomer(env);
    await env.routes.passwordReset(
      customerRequest('/api/v1/auth/password-reset', { body: { email } }),
    );
    const deadline = Date.now() + 3000;
    let resetToken = '';
    while (Date.now() < deadline && resetToken === '') {
      const mail = mailsTo(email).find((m) => m.subject.includes('şifrənin'));
      if (mail) resetToken = /#t=([A-Z2-7]+)/.exec(mail.text)?.[1] ?? '';
      else await new Promise((r) => setTimeout(r, 10));
    }
    expect(resetToken).not.toBe('');
    const target = customerEmail('reset');
    await start(cookie, target);
    expect((await confirm(await mailToken(env, target))).status).toBe(200);
    const res = await env.routes.passwordResetConfirm(
      customerRequest('/api/v1/auth/password-reset/confirm', {
        body: { token: resetToken, newPassword: 'attacker chosen passphrase 5521' },
      }),
    );
    expect(res.status).toBe(422);
  });

  it('limits starts per account, even with the right password', async () => {
    const { cookie } = await signedInCustomer(env);
    for (let i = 0; i < 5; i++) {
      expect((await start(cookie, customerEmail('lim'), 'guess guess')).status).toBe(422);
    }
    const res = await start(cookie, customerEmail('lim'));
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).not.toBeNull();
  });

  it('limits confirm attempts per IP', async () => {
    const ip = '203.0.113.77';
    const hit = () =>
      env.routes.emailChangeConfirm(
        customerRequest('/api/v1/auth/email-change/confirm', {
          body: { token: 'Y'.repeat(32) },
          ip,
        }),
      );
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await hit()).status);
    expect(statuses.slice(0, 10).every((s) => s === 422)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});
