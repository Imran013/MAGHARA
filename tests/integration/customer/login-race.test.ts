import { hash } from '@node-rs/argon2';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDb } from '@/db/driver';
import { customers } from '@/db/schema';
import type * as Password from '@/server/shared/password';
import { createAccountRoutes } from '@/server/customer-api';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerRequest,
  mailToken,
  customerEmail,
  signedInCustomer,
  type CustomerEnv,
} from '../../helpers/customer';

/** Runs once, between a successful password verification and whatever follows it. */
const gate = vi.hoisted(() => ({ after: undefined as (() => Promise<void>) | undefined }));
vi.mock('@/server/shared/password', async (importOriginal) => {
  const real = await importOriginal<typeof Password>();
  return {
    ...real,
    verifyPassword: async (...args: Parameters<typeof real.verifyPassword>) => {
      const ok = await real.verifyPassword(...args);
      const hook = gate.after;
      gate.after = undefined;
      if (ok) await hook?.();
      return ok;
    },
  };
});

const NEW_PASSWORD = 'copper meadow lighthouse 4826';

let env: CustomerEnv;
let account: ReturnType<typeof createAccountRoutes>;
/** `npm run test:pg` runs this on real PostgreSQL as `mg_app`; otherwise PGlite. */
const url = process.env.TEST_APP_DATABASE_URL;
if (url && !new URL(url).pathname.endsWith('_test')) {
  throw new Error('TEST_APP_DATABASE_URL must point at a database whose name ends with _test.');
}
beforeAll(async () => {
  env = await createCustomerEnv(undefined, url ? await createDb(url, { poolMax: 12 }) : undefined);
  account = createAccountRoutes({ deps: env.deps, mailer: env.mail.mailer });
});
afterAll(async () => {
  await env.close();
});

/** Own prefix: on PostgreSQL the suites share one database. */
const signedIn = () => signedInCustomer(env, { email: customerEmail('race') });
const login = (email: string, password: string) =>
  env.routes.login(customerRequest('/api/v1/auth/login', { body: { email, password } }));
const change = async (cookie: string) => {
  const res = await account.password(
    customerRequest('/api/v1/account/password', {
      cookie,
      body: { currentPassword: CUSTOMER_PASSWORD, newPassword: NEW_PASSWORD },
    }),
  );
  expect(res.status).toBe(200);
};
const reset = async (email: string) => {
  env.mail.sent.length = 0; // the reset mail is sent in the background
  const asked = await env.routes.passwordReset(
    customerRequest('/api/v1/auth/password-reset', { body: { email } }),
  );
  expect(asked.status).toBe(202);
  const token = await mailToken(env, email);
  const done = await env.routes.passwordResetConfirm(
    customerRequest('/api/v1/auth/password-reset/confirm', {
      body: { token, newPassword: NEW_PASSWORD },
    }),
  );
  expect(done.status).toBeLessThan(300);
};

/** The old-password login must not leave a usable session behind. */
async function expectNoLiveSession(res: Response): Promise<void> {
  const cookie = res.headers.get('set-cookie')?.split(';', 1)[0];
  if (cookie) {
    const me = await env.routes.me(customerRequest('/api/v1/auth/me', { method: 'GET', cookie }));
    expect(me.status).toBe(401);
  }
  expect(res.status).toBe(401);
}

describe('login with the old password, overlapping a credential change', () => {
  it('gets no session when a password change commits after verification', async () => {
    const { cookie, email } = await signedIn();
    gate.after = () => change(cookie);
    await expectNoLiveSession(await login(email, CUSTOMER_PASSWORD));
  });

  it('gets no session when a password reset commits after verification', async () => {
    const { email } = await signedIn();
    gate.after = () => reset(email);
    await expectNoLiveSession(await login(email, CUSTOMER_PASSWORD));
  });

  it('never writes the old password back through the rehash upgrade', async () => {
    const { cookie, email } = await signedIn();
    const weak = await hash(CUSTOMER_PASSWORD, { memoryCost: 8192, timeCost: 1, parallelism: 1 });
    await env.handle.db
      .update(customers)
      .set({ passwordHash: weak })
      .where(eq(customers.email, email));
    gate.after = () => change(cookie);
    await login(email, CUSTOMER_PASSWORD);
    expect((await login(email, NEW_PASSWORD)).status).toBe(200);
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(401);
  });
});
