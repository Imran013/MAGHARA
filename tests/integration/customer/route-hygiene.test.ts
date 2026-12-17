import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerEmail,
  customerRequest,
  mailToken,
  registerBodyFor,
  type CustomerEnv,
} from '../../helpers/customer';

let env: CustomerEnv;
beforeAll(async () => {
  env = await createCustomerEnv();
});
afterAll(async () => {
  await env.close();
});

describe('customer route declarations', () => {
  it('declares an access level for every route; only session routes use auth: customer', () => {
    const declared = Object.fromEntries(
      Object.values(env.routes).map((r) => [r.meta.route, r.meta.auth]),
    );
    expect(declared).toEqual({
      '/api/v1/auth/register': 'public',
      '/api/v1/auth/login': 'public',
      '/api/v1/auth/logout': 'public',
      '/api/v1/auth/logout-all': 'customer',
      '/api/v1/auth/me': 'customer',
      '/api/v1/auth/verify-email': 'public',
      '/api/v1/auth/verify-email/resend': 'customer',
      '/api/v1/auth/email-change/confirm': 'public',
      '/api/v1/auth/password-reset': 'public',
      '/api/v1/auth/password-reset/confirm': 'public',
    });
  });

  it('serves the routes on the storefront host only', async () => {
    const res = await env.routes.login(
      new Request('https://admin.magara.example/api/v1/auth/login', {
        method: 'POST',
        headers: {
          host: 'admin.magara.example',
          origin: 'https://admin.magara.example',
          'content-type': 'application/json',
          'sec-fetch-site': 'same-origin',
        },
        body: JSON.stringify({ email: 'a@example.invalid', password: 'x' }),
      }),
    );
    expect(res.status).toBe(404);
  });
});

describe('log hygiene', () => {
  it('never logs passwords, tokens, cookies or email addresses', async () => {
    const email = customerEmail('logcheck');
    await env.routes.register(
      customerRequest('/api/v1/auth/register', { body: registerBodyFor(email) }),
    );
    const token = await mailToken(env, email);
    await env.routes.verifyEmail(customerRequest('/api/v1/auth/verify-email', { body: { token } }));
    const res = await env.routes.login(
      customerRequest('/api/v1/auth/login', { body: { email, password: CUSTOMER_PASSWORD } }),
    );
    const cookie = res.headers.get('set-cookie')!.split(';', 1)[0]!;
    await env.routes.me(customerRequest('/api/v1/auth/me', { method: 'GET', cookie }));
    const logged = JSON.stringify(env.lines());
    expect(env.lines().length).toBeGreaterThan(0);
    for (const secret of [email, CUSTOMER_PASSWORD, token, cookie.split('=')[1]!]) {
      expect(logged).not.toContain(secret);
    }
  });
});
