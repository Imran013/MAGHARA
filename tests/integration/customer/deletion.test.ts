import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  auditLog,
  authTokens,
  customerAddresses,
  customerSessions,
  customers,
  orderAddresses,
  orderLines,
  orders,
} from '@/db/schema';
import { createAccountRoutes } from '@/server/customer-api';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerRequest,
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

const NEW_PASSWORD = 'copper meadow lighthouse 4826';
const GIFT = 'for my beloved Leyla';
const PHONE = '+994501234567';

const remove = (cookie: string, currentPassword: string) =>
  account.deletion(
    customerRequest('/api/v1/account/deletion', { body: { currentPassword }, cookie }),
  );
const login = (email: string, password: string) =>
  env.routes.login(customerRequest('/api/v1/auth/login', { body: { email, password } }));
const profile = (cookie: string) =>
  account.profile(customerRequest('/api/v1/account', { method: 'GET', cookie }));
const idOf = async (email: string) => {
  const [row] = await env.handle.db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.email, email));
  return row!.id;
};
const rowOf = async (id: string) => {
  const [row] = await env.handle.db.select().from(customers).where(eq(customers.id, id));
  return row!;
};

/** One paid order with a gift line, a delivery address and a lookup token for the customer. */
function seedOrder(customerId: string, email: string): Promise<string> {
  // One transaction: the deferred order-total check runs at commit, after the line exists.
  return env.handle.db.transaction((db) => insertOrder(db, customerId, email));
}

async function insertOrder(
  db: Parameters<Parameters<typeof env.handle.db.transaction>[0]>[0],
  customerId: string,
  email: string,
): Promise<string> {
  const first = async (q: ReturnType<typeof sql>) =>
    ((await db.execute(q)) as unknown as { rows: { id: string }[] }).rows[0]!.id;
  const product = await first(
    sql`INSERT INTO products (kind) VALUES ('standard') RETURNING id::text AS id`,
  );
  const variant = await first(
    sql`INSERT INTO product_variants (product_id, product_kind, sku, price_minor) VALUES (${product}, 'standard', ${'DEL-' + customerId}, 500) RETURNING id::text AS id`,
  );
  const number = `MG-2026-${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
  const order =
    await first(sql`INSERT INTO orders (number, customer_id, contact_email, contact_phone, contact_name,
      payment_status, payment_method, subtotal_minor, discount_minor, delivery_minor, tax_minor, total_minor,
      is_test, terms_accepted_at, locale, requires_age_check, notes_customer)
    VALUES (${number}, ${customerId}, ${email}, ${PHONE}, 'Aysel', 'initiated', 'online', 1000, 0, 200, 0, 1200,
      true, now(), 'az', false, 'ring twice') RETURNING id::text AS id`);
  await db.execute(sql`INSERT INTO order_lines (order_id, type, variant_id, name_snapshot, sku_snapshot,
      unit_price_minor, quantity, age_restricted, gift_message)
    VALUES (${order}, 'variant', ${variant}, 'n', 's', 500, 2, false, ${GIFT})`);
  await db.execute(sql`INSERT INTO order_addresses (order_id, recipient_name, phone, city, street_line)
    VALUES (${order}, 'Aysel', ${PHONE}, 'Bakı', 'Nizami 5')`);
  await db.execute(sql`INSERT INTO order_access_tokens (order_id, token_hash, origin, expires_at)
    VALUES (${order}, ${Buffer.alloc(32, 7)}, 'lookup', now() + interval '1 hour')`);
  return order;
}

describe('POST /account/deletion', () => {
  it('requires a customer session and a body', async () => {
    expect(account.deletion.meta.auth).toBe('customer');
    expect((await remove('', CUSTOMER_PASSWORD)).status).toBe(401);
    const { cookie } = await signedInCustomer(env);
    const res = await account.deletion(
      customerRequest('/api/v1/account/deletion', { body: {}, cookie }),
    );
    expect(res.status).toBe(422);
  });

  it('rejects a wrong password and changes nothing', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const id = await idOf(email);
    const before = await rowOf(id);
    const res = await remove(cookie, 'not the password');
    expect(res.status).toBe(422);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await problemOf(res)).errors).toMatchObject([{ code: 'invalid_password' }]);
    expect(await rowOf(id)).toEqual(before);
    expect((await profile(cookie)).status).toBe(200);
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(200);
    const done = await env.handle.db.select().from(auditLog).where(eq(auditLog.entityId, id));
    expect(done.map((r) => r.action)).not.toContain('account.deletion.completed');
  });

  it('anonymises, revokes, keeps orders without contact data and mails the old address', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const other = (await login(email, CUSTOMER_PASSWORD)).headers
      .get('set-cookie')!
      .split(';', 1)[0]!;
    const id = await idOf(email);
    const { db } = env.handle;
    await db
      .update(customers)
      .set({ marketingConsent: true, marketingConsentAt: new Date(), phone: PHONE })
      .where(eq(customers.id, id));
    await db.insert(customerAddresses).values({
      customerId: id,
      recipientName: 'Aysel',
      phone: PHONE,
      city: 'Bakı',
      streetLine: 'Nizami 5',
    });
    const orderId = await seedOrder(id, email);
    env.mail.sent.length = 0;

    const res = await remove(cookie, CUSTOMER_PASSWORD);
    expect(res.status).toBe(204);
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0');

    const row = await rowOf(id);
    expect(row).toMatchObject({
      status: 'anonymised',
      passwordHash: null,
      phone: null,
      marketingConsent: false,
      marketingConsentAt: null,
      fullName: 'Anonymised',
    });
    expect(row.anonymisedAt).not.toBeNull();
    expect(row.email).not.toBe(email);
    expect(row.email.endsWith('@anonymised.invalid')).toBe(true);
    expect(
      await db.select().from(customerAddresses).where(eq(customerAddresses.customerId, id)),
    ).toEqual([]);
    const sessions = await db
      .select()
      .from(customerSessions)
      .where(eq(customerSessions.customerId, id));
    expect(sessions.every((s) => s.revokedAt !== null)).toBe(true);
    expect((await profile(cookie)).status).toBe(401);
    expect((await profile(other)).status).toBe(401);
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(401);

    const [order] = await db.select().from(orders).where(eq(orders.id, orderId));
    expect(order).toMatchObject({
      totalMinor: 1200,
      subtotalMinor: 1000,
      contactEmail: null,
      contactPhone: null,
      contactName: null,
      notesCustomer: null,
    });
    expect(order!.anonymisedAt).not.toBeNull();
    const [line] = await db.select().from(orderLines).where(eq(orderLines.orderId, orderId));
    expect(line).toMatchObject({ giftMessage: null, quantity: 2, unitPriceMinor: 500 });
    const [addr] = await db
      .select()
      .from(orderAddresses)
      .where(eq(orderAddresses.orderId, orderId));
    expect(addr).toMatchObject({ recipientName: null, phone: null, city: null, streetLine: null });
    const lookup = (await db.execute(
      sql`SELECT revoked_at FROM order_access_tokens WHERE order_id = ${orderId}`,
    )) as unknown as { rows: { revoked_at: unknown }[] };
    expect(lookup.rows[0]!.revoked_at).not.toBeNull();

    const audit = await db.select().from(auditLog).where(eq(auditLog.entityId, id));
    const completed = audit.filter((r) => r.action === 'account.deletion.completed');
    expect(completed).toHaveLength(1);
    expect(JSON.stringify(completed)).not.toMatch(/example\.invalid|Aysel|\+994|violet/);

    await vi.waitFor(() => expect(env.mail.sent.filter((m) => m.to === email)).toHaveLength(1));
    expect(env.mail.sent.filter((m) => m.to === row.email)).toEqual([]);
  });

  it('answers a repeat call 401 and changes nothing', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const id = await idOf(email);
    expect((await remove(cookie, CUSTOMER_PASSWORD)).status).toBe(204);
    const after = await rowOf(id);
    const count = async () =>
      (await env.handle.db.select().from(auditLog).where(eq(auditLog.entityId, id))).length;
    const audits = await count();
    expect((await remove(cookie, CUSTOMER_PASSWORD)).status).toBe(401);
    expect(await rowOf(id)).toEqual(after);
    expect(await count()).toBe(audits);
  });

  it('leaves a disabled account untouched', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const id = await idOf(email);
    await env.handle.db.update(customers).set({ status: 'disabled' }).where(eq(customers.id, id));
    const before = await rowOf(id);
    expect((await remove(cookie, CUSTOMER_PASSWORD)).status).toBe(401);
    expect(await rowOf(id)).toEqual(before);
  });

  it('deletes pending tokens, including a pending email-change target', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const id = await idOf(email);
    await env.handle.db.insert(authTokens).values({
      purpose: 'email_change',
      targetEmail: 'new-address@example.test',
      tokenHash: Buffer.alloc(32, 9),
      customerId: id,
      expiresAt: new Date(Date.now() + 3_600_000),
    });
    expect((await remove(cookie, CUSTOMER_PASSWORD)).status).toBe(204);
    const tokens = await env.handle.db
      .select()
      .from(authTokens)
      .where(eq(authTokens.customerId, id));
    expect(tokens.filter((t) => t.usedAt === null)).toEqual([]);
  });

  it('never yields an active account with a lost password when racing a login', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const id = await idOf(email);
    const [del, log] = await Promise.all([
      remove(cookie, CUSTOMER_PASSWORD),
      login(email, CUSTOMER_PASSWORD),
    ]);
    expect(del.status).toBe(204);
    expect([200, 401]).toContain(log.status);
    expect((await rowOf(id)).status).toBe('anonymised');
    const live = await env.handle.db
      .select()
      .from(customerSessions)
      .where(eq(customerSessions.customerId, id));
    // A session the racing login created before the lock is revoked by the deletion.
    expect(live.filter((s) => s.revokedAt === null)).toEqual([]);
    expect((await login(email, CUSTOMER_PASSWORD)).status).toBe(401);
  });

  it('is atomic against a concurrent password change', async () => {
    const { cookie, email } = await signedInCustomer(env);
    const id = await idOf(email);
    const change = account.password(
      customerRequest('/api/v1/account/password', {
        body: { currentPassword: CUSTOMER_PASSWORD, newPassword: NEW_PASSWORD },
        cookie,
      }),
    );
    const [del, pw] = await Promise.all([remove(cookie, CUSTOMER_PASSWORD), change]);
    const row = await rowOf(id);
    if (del.status === 204) {
      expect(row.status).toBe('anonymised');
      expect(row.passwordHash).toBeNull();
    } else {
      expect(del.status).toBe(401);
      expect(row.status).toBe('active');
      expect(pw.status).toBe(200);
    }
    expect((await login(email, NEW_PASSWORD)).status).toBe(row.status === 'active' ? 200 : 401);
  });
});
