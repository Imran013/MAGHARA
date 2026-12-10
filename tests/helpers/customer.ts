import type { DbHandle } from '@/db/driver';
import { createCustomerAuthRoutes } from '@/server/customer-api';
import type { CustomerAuthConfig } from '@/server/customer';
import type { RouteDeps } from '@/server/http';
import { createMigratedDb } from '../integration/db/helpers';
import { ORIGIN, makeDeps } from './http';
import { captureMailer, freshIp, type Clock } from './staff';

export const CUSTOMER_PASSWORD = 'violet lantern harbour 7391';
export const CUSTOMER_AUTH: CustomerAuthConfig = {
  hmacKey: Uint8Array.from({ length: 32 }, (_, i) => 255 - i),
};

export interface CustomerEnv {
  handle: DbHandle;
  clock: Clock;
  deps: RouteDeps;
  routes: ReturnType<typeof createCustomerAuthRoutes>;
  mail: ReturnType<typeof captureMailer>;
  lines: () => Record<string, unknown>[];
  close(): Promise<void>;
}

/** A migrated PGlite database with the customer auth routes wired to a controllable clock. */
export async function createCustomerEnv(
  start = '2026-12-09T09:00:00Z',
  existing?: DbHandle,
): Promise<CustomerEnv> {
  const handle = existing ?? (await createMigratedDb());
  const clock: Clock = {
    now: new Date(start),
    advance(ms) {
      clock.now = new Date(clock.now.getTime() + ms);
    },
  };
  const made = makeDeps({
    db: async () => handle.db,
    now: () => clock.now,
    trustedProxyCidrs: ['127.0.0.1/32'],
  });
  const mail = captureMailer();
  const routes = createCustomerAuthRoutes({
    deps: made.deps,
    auth: CUSTOMER_AUTH,
    mailer: mail.mailer,
  });
  return {
    handle,
    clock,
    deps: made.deps,
    routes,
    mail,
    lines: made.lines,
    close: () => handle.close(),
  };
}

let counter = 0;
export const customerEmail = (prefix = 'shopper') => `${prefix}${++counter}@example.invalid`;

export function customerRequest(
  path: string,
  init: {
    method?: 'GET' | 'POST';
    body?: unknown;
    cookie?: string;
    ip?: string;
    headers?: Record<string, string>;
  } = {},
): Request {
  const method = init.method ?? 'POST';
  const headers: Record<string, string> = {
    host: new URL(ORIGIN).host,
    'x-forwarded-for': init.ip ?? freshIp(),
    'user-agent': 'vitest',
    ...(method !== 'GET'
      ? { origin: ORIGIN, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }
      : {}),
    ...(init.cookie ? { cookie: init.cookie } : {}),
    ...init.headers,
  };
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    ...(method !== 'GET' && init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

export const registerBodyFor = (email: string, extra: Record<string, unknown> = {}) => ({
  email,
  password: CUSTOMER_PASSWORD,
  fullName: 'Aysel Mammadova',
  termsAccepted: true,
  ...extra,
});

/** Registers, waits for the verification mail and returns its token. */
export async function registerAndVerifyToken(
  env: CustomerEnv,
  email: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const res = await env.routes.register(
    customerRequest('/api/v1/auth/register', { body: registerBodyFor(email, extra) }),
  );
  if (res.status !== 202) throw new Error(`register failed: ${res.status}`);
  return mailToken(env, email);
}

export async function mailToken(env: CustomerEnv, to: string, index = -1): Promise<string> {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const mails = env.mail.sent.filter((m) => m.to === to);
    const m = index < 0 ? mails[mails.length + index] : mails[index];
    if (m) {
      const t = /#t=([A-Z2-7]+)/.exec(m.text);
      if (t?.[1]) return t[1];
    }
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('no token mail');
}

/** Registers (and optionally verifies) a customer, then signs in. Returns the cookie pair. */
export async function signedInCustomer(
  env: CustomerEnv,
  opts: { verify?: boolean; email?: string } = {},
): Promise<{ email: string; cookie: string }> {
  const email = opts.email ?? customerEmail();
  const token = await registerAndVerifyToken(env, email);
  if (opts.verify) {
    const v = await env.routes.verifyEmail(
      customerRequest('/api/v1/auth/verify-email', { body: { token } }),
    );
    if (v.status !== 200) throw new Error(`verify failed: ${v.status}`);
  }
  const res = await env.routes.login(
    customerRequest('/api/v1/auth/login', { body: { email, password: CUSTOMER_PASSWORD } }),
  );
  if (res.status !== 200) throw new Error(`login failed: ${res.status}`);
  return { email, cookie: res.headers.get('set-cookie')?.split(';', 1)[0] ?? '' };
}
