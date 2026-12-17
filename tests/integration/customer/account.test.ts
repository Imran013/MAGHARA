import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consentRecord, customerAddresses, customers } from '@/db/schema';
import { createAccountRoutes } from '@/server/customer-api';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerRequest,
  signedInCustomer,
  type CustomerEnv,
} from '../../helpers/customer';
import { ORIGIN } from '../../helpers/http';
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

const NEW_PASSWORD = 'copper meadow lighthouse 4826';
const address = {
  recipientName: 'Aysel Mammadova',
  phone: '+994501234567',
  city: 'Bakı',
  streetLine: 'Nizami küçəsi 5',
};

/** `customerRequest` only types GET and POST; PATCH and DELETE are built from its POST form. */
function req(method: string, path: string, cookie?: string, body?: unknown): Request {
  const extra = cookie ? { cookie } : {};
  if (method === 'GET' || method === 'POST') {
    return customerRequest(path, { method, body, ...extra });
  }
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: customerRequest(path, extra).headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const at = (id: string) => ({ params: Promise.resolve({ id }) });
const create = (cookie: string, extra: Record<string, unknown> = {}) =>
  account.addressCreate(req('POST', '/api/v1/account/addresses', cookie, { ...address, ...extra }));
const createId = async (cookie: string, extra: Record<string, unknown> = {}) =>
  ((await (await create(cookie, extra)).json()) as { id: string }).id;
const patch = (cookie: string, id: string, body: unknown) =>
  account.addressUpdate(req('PATCH', `/api/v1/account/addresses/${id}`, cookie, body), at(id));
const remove = (cookie: string, id: string) =>
  account.addressDelete(req('DELETE', `/api/v1/account/addresses/${id}`, cookie), at(id));
const list = async (cookie: string) => {
  const res = await account.addresses(req('GET', '/api/v1/account/addresses', cookie));
  return ((await res.json()) as { items: { id: string; city: string; isDefault: boolean }[] })
    .items;
};
const defaults = async (cookie: string) =>
  (await list(cookie)).filter((a) => a.isDefault).map((a) => a.id);
const profile = (cookie?: string) => account.profile(req('GET', '/api/v1/account', cookie));
const update = (cookie: string, body: unknown) =>
  account.profileUpdate(req('PATCH', '/api/v1/account', cookie, body));

describe('route declarations', () => {
  it('requires a customer session on every account route', async () => {
    expect(Object.values(account).map((r) => r.meta.auth)).toEqual(Array(9).fill('customer'));
    expect((await profile()).status).toBe(401);
    expect((await update('', { fullName: 'X' })).status).toBe(401);
  });

  it('rejects a cross-origin write', async () => {
    const { cookie } = await signedInCustomer(env);
    const request = req('PATCH', '/api/v1/account', cookie, { fullName: 'X' });
    request.headers.set('origin', 'https://evil.example');
    expect((await account.profileUpdate(request)).status).toBe(403);
  });
});

describe('profile', () => {
  it('reads and patches the profile; email is not patchable', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const res = await update(cookie, {
      fullName: 'Leyla Aliyeva',
      phone: '+994 50 111-22-33',
      preferredLocale: 'en',
    });
    expect(res.status).toBe(200);
    const expected = {
      email,
      emailVerified: false,
      fullName: 'Leyla Aliyeva',
      phone: '+994501112233',
      preferredLocale: 'en',
      marketingConsent: false,
    };
    expect(await res.json()).toEqual(expected);
    expect(await (await profile(cookie)).json()).toEqual(expected);
    expect((await update(cookie, { phone: null })).status).toBe(200);
    for (const body of [{ email: 'new@example.invalid' }, { status: 'disabled' }, {}]) {
      expect((await update(cookie, body)).status).toBe(422);
    }
    expect(await (await profile(cookie)).json()).toMatchObject({ email, phone: null });
  });

  it('records each consent change once, next to the cached value', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const row = async () =>
      (await env.handle.db.select().from(customers).where(eq(customers.email, email)))[0]!;
    const ledger = async () =>
      (
        await env.handle.db
          .select()
          .from(consentRecord)
          .where(eq(consentRecord.customerId, (await row()).id))
      ).filter((r) => r.source === 'account_settings');

    await update(cookie, { marketingConsent: true });
    await update(cookie, { marketingConsent: true }); // retry: no second row
    expect((await row()).marketingConsentAt).toEqual(env.clock.now);
    expect((await ledger()).map((r) => r.granted)).toEqual([true]);
    await update(cookie, { marketingConsent: false });
    expect((await row()).marketingConsent).toBe(false);
    expect((await ledger()).map((r) => r.granted).sort()).toEqual([false, true]);
  });
});

describe('addresses', () => {
  it("answers 404 for another customer's address and leaves it untouched", async () => {
    const a = await signedInCustomer(env);
    const b = await signedInCustomer(env);
    const bId = await createId(b.cookie, { isDefault: true });
    const aId = await createId(a.cookie, { isDefault: true });

    expect(await list(a.cookie)).toHaveLength(1);
    expect((await patch(a.cookie, bId, { city: 'Gəncə', isDefault: true })).status).toBe(404);
    expect((await remove(a.cookie, bId)).status).toBe(404);
    expect(await defaults(a.cookie)).toEqual([aId]); // the failed patch did not clear A's default
    expect(await list(b.cookie)).toMatchObject([{ id: bId, city: 'Bakı', isDefault: true }]);
  });

  it('keeps at most one default through create, switch and delete', async () => {
    const { cookie } = await signedInCustomer(env);
    const first = await createId(cookie, { isDefault: true });
    const second = await createId(cookie, { isDefault: true });
    expect(await defaults(cookie)).toEqual([second]);
    expect((await patch(cookie, first, { isDefault: true })).status).toBe(200);
    expect(await defaults(cookie)).toEqual([first]);
    expect((await remove(cookie, first)).status).toBe(204);
    expect(await defaults(cookie)).toEqual([]);
    expect((await remove(cookie, first)).status).toBe(404);
  });

  it('rejects the 11th address with 409, also when two requests race', async () => {
    const { cookie } = await signedInCustomer(env);
    for (let i = 0; i < 9; i++) expect((await create(cookie)).status).toBe(201);
    const codes = (await Promise.all([create(cookie), create(cookie)])).map((r) => r.status);
    expect(codes.sort()).toEqual([201, 409]);
    const res = await create(cookie, { isDefault: true });
    expect((await problemOf(res)).type).toMatch(/\/problems\/conflict$/);
    expect(await list(cookie)).toHaveLength(10);
  });

  it('rejects unknown and invalid fields', async () => {
    const { cookie } = await signedInCustomer(env);
    expect((await create(cookie, { customerId: crypto.randomUUID() })).status).toBe(422);
    expect((await create(cookie, { phone: '0501234567' })).status).toBe(422);
    const id = await createId(cookie);
    expect((await patch(cookie, id, { city: null })).status).toBe(422);
    expect((await patch(cookie, id, {})).status).toBe(422);
    expect((await patch(cookie, 'not-a-uuid', { city: 'Gəncə' })).status).toBe(422);
    const rows = await env.handle.db
      .select()
      .from(customerAddresses)
      .where(eq(customerAddresses.id, id));
    expect(rows[0]?.city).toBe('Bakı');
  });
});

describe('password change', () => {
  const change = (cookie: string, currentPassword: string, newPassword = NEW_PASSWORD) =>
    account.password(
      req('POST', '/api/v1/account/password', cookie, { currentPassword, newPassword }),
    );
  const login = (email: string, password: string) =>
    env.routes.login(customerRequest('/api/v1/auth/login', { body: { email, password } }));
  const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';', 1)[0]!;

  it('rejects a wrong current password and a weak new one, changing nothing', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const wrong = await change(cookie, 'not the password');
    expect(wrong.status).toBe(422);
    expect(wrong.headers.get('set-cookie')).toBeNull();
    expect((await problemOf(wrong)).errors).toMatchObject([{ code: 'invalid_password' }]);
    expect((await change(cookie, CUSTOMER_PASSWORD, 'short')).status).toBe(422);
    expect((await profile(cookie)).status).toBe(200);
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(200);
  });

  it('revokes other sessions, rotates the current one and logs no secrets', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const other = cookieOf(await login(email, CUSTOMER_PASSWORD));
    const res = await change(cookie, CUSTOMER_PASSWORD);
    expect(res.status).toBe(200);
    const fresh = cookieOf(res);
    expect(fresh).not.toBe(cookie);
    expect((await profile(cookie)).status).toBe(401);
    expect((await profile(other)).status).toBe(401);
    expect((await profile(fresh)).status).toBe(200);
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(401);
    expect((await login(email, NEW_PASSWORD)).status).toBe(200);
    const logged = JSON.stringify(env.lines());
    for (const secret of [email, CUSTOMER_PASSWORD, NEW_PASSWORD, fresh.split('=')[1]!]) {
      expect(logged).not.toContain(secret);
    }
  });

  it('limits attempts per account, even with the right password', async () => {
    const { cookie } = await signedInCustomer(env);
    for (let i = 0; i < 5; i++) expect((await change(cookie, 'guess guess')).status).toBe(422);
    const res = await change(cookie, CUSTOMER_PASSWORD);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).not.toBeNull();
  });
});
