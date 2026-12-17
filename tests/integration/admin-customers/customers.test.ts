import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, customerSessions, customers } from '@/db/schema';
import type { AdminCustomerDetailView, AdminCustomerListItem } from '@/contracts/admin-customers';
import { createAccountRoutes } from '@/server/customer-api';
import {
  CUSTOMER_PASSWORD,
  createCustomerEnv,
  customerRequest,
  signedInCustomer,
  type CustomerEnv,
} from '../../helpers/customer';
import {
  adminRequest,
  createStaffEnv,
  problemOf,
  refreshStepUp,
  signedIn,
  withId,
  type StaffEnv,
} from '../../helpers/staff';

let env: StaffEnv;
let cenv: CustomerEnv;
let account: ReturnType<typeof createAccountRoutes>;
let reader: { id: string; cookie: string };
let writer: { id: string; cookie: string };
let exporter: { id: string; cookie: string };

type Page = { items: AdminCustomerListItem[]; nextCursor: string | null };
const db = () => env.handle.db;
const routes = () => env.customers;

const list = (query: string, cookie = reader.cookie) =>
  routes().list(adminRequest(`/api/v1/admin/customers${query}`, { cookie }));
const get = (id: string, cookie = reader.cookie) =>
  routes().get(adminRequest(`/api/v1/admin/customers/${id}`, { cookie }), withId(id) as never);
const disable = (id: string, cookie = writer.cookie, body: unknown = {}) =>
  routes().disable(
    adminRequest(`/api/v1/admin/customers/${id}/disable`, { cookie, body }),
    withId(id) as never,
  );
const erase = (id: string, cookie = writer.cookie, body: unknown = { note: 'Email request' }) =>
  routes().analyticsErasure(
    adminRequest(`/api/v1/admin/customers/${id}/analytics-erasure`, { cookie, body }),
    withId(id) as never,
  );
const exportAll = (query = '', cookie = exporter.cookie) =>
  routes().export(adminRequest(`/api/v1/admin/customers/export${query}`, { cookie }));

const idOf = async (email: string) => {
  const [row] = await db()
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.email, email));
  return row!.id;
};
const auditFor = async (action: string, id?: string) =>
  (await db().select().from(auditLog)).filter(
    (a) => a.action === action && (id === undefined || a.entityId === id),
  );

async function newCustomer(fullName?: string, phone?: string) {
  const { email, cookie } = await signedInCustomer(cenv);
  const id = await idOf(email);
  if (fullName !== undefined || phone !== undefined) {
    await db()
      .update(customers)
      .set({ ...(fullName ? { fullName } : {}), ...(phone ? { phone } : {}) })
      .where(eq(customers.id, id));
  }
  return { id, email, cookie };
}

async function seedOrder(customerId: string, email: string): Promise<string> {
  return db().transaction(async (tx) => {
    const first = async (q: ReturnType<typeof sql>) =>
      ((await tx.execute(q)) as unknown as { rows: { id: string }[] }).rows[0]!.id;
    const product = await first(
      sql`INSERT INTO products (kind) VALUES ('standard') RETURNING id::text AS id`,
    );
    const variant = await first(
      sql`INSERT INTO product_variants (product_id, product_kind, sku, price_minor) VALUES (${product}, 'standard', ${'ADM-' + customerId}, 500) RETURNING id::text AS id`,
    );
    const number = `MG-2026-${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;
    const order =
      await first(sql`INSERT INTO orders (number, customer_id, contact_email, contact_phone, contact_name,
      payment_status, payment_method, subtotal_minor, discount_minor, delivery_minor, tax_minor, total_minor,
      is_test, terms_accepted_at, locale, requires_age_check)
    VALUES (${number}, ${customerId}, ${email}, '+994501234567', 'Aysel', 'initiated', 'online', 1000, 0, 200, 0, 1200,
      true, now(), 'az', false) RETURNING id::text AS id`);
    await tx.execute(sql`INSERT INTO order_lines (order_id, type, variant_id, name_snapshot, sku_snapshot,
      unit_price_minor, quantity, age_restricted)
    VALUES (${order}, 'variant', ${variant}, 'n', 's', 500, 2, false)`);
    return order;
  });
}

beforeAll(async () => {
  env = await createStaffEnv();
  cenv = await createCustomerEnv('2026-12-09T09:00:00Z', env.handle);
  account = createAccountRoutes({ deps: cenv.deps, mailer: cenv.mail.mailer });
  reader = await signedIn(env, 'Customer reader', ['customers.read']);
  writer = await signedIn(env, 'Customer writer', ['customers.write']);
  exporter = await signedIn(env, 'Customer exporter', ['customers.export']);
});
afterAll(async () => {
  await cenv.handle.close();
});

describe('permissions', () => {
  it('each endpoint refuses a caller holding only another customers permission', async () => {
    const c = await newCustomer();
    expect((await list('', writer.cookie)).status).toBe(403);
    expect((await get(c.id, exporter.cookie)).status).toBe(403);
    expect((await disable(c.id, reader.cookie)).status).toBe(403);
    expect((await erase(c.id, exporter.cookie)).status).toBe(403);
    expect((await exportAll('', reader.cookie)).status).toBe(403);
    expect((await list('', '')).status).toBe(401);
    expect((await exportAll('', '')).status).toBe(401);
    expect((await auditFor('customer.disable', c.id)).length).toBe(0);
  });
});

describe('GET /admin/customers', () => {
  it('searches name, email and phone case-insensitively, filters by status and paginates', async () => {
    const a = await newCustomer('Zeynəb Quliyeva', '+994551110001');
    const b = await newCustomer('Zeynəb Hasanova');
    const marker = a.email.slice(0, 8);
    const byName = (await (await list('?q=zEYNƏB')).json()) as Page;
    expect(byName.items.map((i) => i.id)).toEqual(expect.arrayContaining([a.id, b.id]));
    const byEmail = (await (await list(`?q=${marker.toUpperCase()}`)).json()) as Page;
    expect(byEmail.items.map((i) => i.id)).toContain(a.id);
    const byPhone = (await (await list('?q=551110001')).json()) as Page;
    expect(byPhone.items.map((i) => i.id)).toEqual([a.id]);
    // `%` is a literal, not a wildcard.
    expect(((await (await list('?q=%25%25')).json()) as Page).items).toEqual([]);

    await disable(b.id);
    const disabled = (await (await list('?status=disabled')).json()) as Page;
    expect(disabled.items.map((i) => i.id)).toContain(b.id);
    expect(disabled.items.map((i) => i.id)).not.toContain(a.id);

    const first = (await (await list('?limit=1')).json()) as Page;
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    const next = (await (await list(`?limit=50&cursor=${first.nextCursor}`)).json()) as Page;
    expect(next.items.map((i) => i.id)).not.toContain(first.items[0]!.id);
    // A cursor fits only its filters; bad filters are 422.
    expect((await list(`?status=active&cursor=${first.nextCursor}`)).status).toBe(422);
    expect((await list('?status=nope')).status).toBe(422);
    expect((await list('?q=a')).status).toBe(422);
  });

  it('never exposes credentials, tokens or sessions', async () => {
    const c = await newCustomer();
    const text = await (await list(`?q=${c.email.slice(0, 8)}`)).text();
    expect(text).not.toMatch(/passwordHash|password_hash|argon2|token|session/i);
  });
});

describe('GET /admin/customers/{id}', () => {
  it('shows profile and order summaries without credentials; unknown id is 404', async () => {
    const c = await newCustomer('Nigar Əliyeva');
    const orderId = await seedOrder(c.id, c.email);
    const res = await get(c.id);
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toMatch(/passwordHash|password_hash|argon2|tokenHash|session/i);
    const view = JSON.parse(raw) as AdminCustomerDetailView;
    expect(view).toMatchObject({ id: c.id, email: c.email, fullName: 'Nigar Əliyeva' });
    expect(view.orderCount).toBe(1);
    expect(view.orders[0]).toMatchObject({ id: orderId, total: { amountMinor: 1200 } });
    expect((await get(crypto.randomUUID())).status).toBe(404);
  });

  it('anonymised customers are searchable by status but show no personal data', async () => {
    const c = await newCustomer('Leyla Məmmədova', '+994551110002');
    await db()
      .update(customers)
      .set({
        status: 'anonymised',
        anonymisedAt: new Date(),
        email: `anonymised-${c.id}@anonymised.invalid`,
        fullName: 'Anonymised',
        phone: null,
        passwordHash: null,
        emailVerifiedAt: null,
      })
      .where(eq(customers.id, c.id));
    const found = (await (await list('?status=anonymised')).json()) as Page;
    const item = found.items.find((i) => i.id === c.id)!;
    expect(item).toMatchObject({ status: 'anonymised', fullName: null, email: null, phone: null });
    const view = (await (await get(c.id)).json()) as AdminCustomerDetailView;
    expect(view).toMatchObject({ fullName: null, email: null, phone: null, emailVerified: false });
    expect(JSON.stringify(view)).not.toContain('Leyla');
    expect((await disable(c.id)).status).toBe(409);
  });
});

describe('POST /admin/customers/{id}/disable', () => {
  it('disables, revokes every session, blocks login, audits, and a repeat is a no-op', async () => {
    const c = await newCustomer();
    const other = (
      await cenv.routes.login(
        customerRequest('/api/v1/auth/login', {
          body: { email: c.email, password: CUSTOMER_PASSWORD },
        }),
      )
    ).headers
      .get('set-cookie')!
      .split(';', 1)[0]!;
    const profile = (cookie: string) =>
      account.profile(customerRequest('/api/v1/account', { method: 'GET', cookie }));
    expect((await profile(c.cookie)).status).toBe(200);

    const res = await disable(c.id, writer.cookie, { reason: 'Abuse report' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: c.id, status: 'disabled' });

    expect((await profile(c.cookie)).status).toBe(401);
    expect((await profile(other)).status).toBe(401);
    const live = (await db().select().from(customerSessions)).filter(
      (s) => s.customerId === c.id && s.revokedAt === null,
    );
    expect(live).toEqual([]);
    const login = await cenv.routes.login(
      customerRequest('/api/v1/auth/login', {
        body: { email: c.email, password: CUSTOMER_PASSWORD },
      }),
    );
    expect(login.status).not.toBe(200);

    const audit = await auditFor('customer.disable', c.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorType: 'staff',
      actorId: writer.id,
      permission: 'customers.write',
      before: { status: 'active' },
      after: { status: 'disabled' },
    });
    expect(JSON.stringify(audit[0])).not.toContain('Abuse report');

    const again = await disable(c.id);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ id: c.id, status: 'disabled' });
    expect(await auditFor('customer.disable', c.id)).toHaveLength(1);
  });

  it('validates the body and the id, and 404s an unknown customer', async () => {
    const c = await newCustomer();
    expect((await disable(c.id, writer.cookie, { reason: 'x' })).status).toBe(422);
    expect((await disable(c.id, writer.cookie, { extra: 1 })).status).toBe(422);
    expect((await disable('not-a-uuid')).status).toBe(422);
    expect((await disable(crypto.randomUUID())).status).toBe(404);
    expect((await get(c.id).then((r) => r.json())) as AdminCustomerDetailView).toMatchObject({
      status: 'active',
    });
  });
});

describe('POST /admin/customers/{id}/analytics-erasure', () => {
  it('records an audited request without touching the customer or storing the note', async () => {
    const c = await newCustomer();
    const before = (await db().select().from(customers).where(eq(customers.id, c.id)))[0]!;
    const res = await erase(c.id, writer.cookie, { note: 'Sent from aysel@example.invalid' });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ id: c.id, recorded: true });
    const audit = await auditFor('customer.analytics_erasure.request', c.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorId: writer.id, permission: 'customers.write' });
    expect(JSON.stringify(audit[0])).not.toContain('aysel@example.invalid');
    expect((await db().select().from(customers).where(eq(customers.id, c.id)))[0]).toEqual(before);

    expect((await erase(c.id, writer.cookie, {})).status).toBe(422);
    expect((await erase(crypto.randomUUID())).status).toBe(404);
  });
});

describe('GET /admin/customers/export', () => {
  it('needs a fresh step-up: a stale verification is 401 two-factor-required', async () => {
    const stale = await signedIn(env, 'Customer exporter');
    env.clock.advance(11 * 60_000);
    const res = await exportAll('', stale.cookie);
    expect(res.status).toBe(401);
    expect((await problemOf(res)).type).toMatch(/\/two-factor-required$/);
    expect(await auditFor('customer.export')).toEqual([]);
    await refreshStepUp(env, exporter);
  });

  it('exports PII as JSON or CSV, audits only the row count, and skips anonymised rows', async () => {
    const c = await newCustomer('=cmd|calc', '+994551110003');
    const gone = await newCustomer('Silinən');
    await db()
      .update(customers)
      .set({
        status: 'anonymised',
        anonymisedAt: new Date(),
        email: `anonymised-${gone.id}@anonymised.invalid`,
        fullName: 'Anonymised',
        phone: null,
        passwordHash: null,
      })
      .where(eq(customers.id, gone.id));
    await refreshStepUp(env, exporter);

    const res = await exportAll();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-disposition')).toContain('customers.json');
    const raw = await res.text();
    expect(raw).not.toMatch(/passwordHash|password_hash|argon2|token|session/i);
    const body = JSON.parse(raw) as { items: { id: string; email: string }[] };
    expect(body.items.map((i) => i.id)).toContain(c.id);
    expect(body.items.map((i) => i.id)).not.toContain(gone.id);

    const csv = await exportAll('?format=csv');
    expect(csv.headers.get('content-type')).toContain('text/csv');
    const text = await csv.text();
    expect(text.split('\r\n')[0]).toBe(
      'id,fullName,email,phone,status,emailVerified,marketingConsent,preferredLocale,createdAt,lastLoginAt',
    );
    // A formula-looking name is neutralised; a real phone number is left alone.
    expect(text).toContain("'=cmd|calc");
    expect(text).toContain('+994551110003');

    const audit = await auditFor('customer.export');
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatchObject({
      actorId: exporter.id,
      permission: 'customers.export',
      metadata: { rowCount: body.items.length, format: 'json' },
    });
    for (const a of audit) {
      expect(JSON.stringify(a)).not.toContain(c.email);
      expect(JSON.stringify(a)).not.toContain('+994551110003');
    }
    expect((await exportAll('?format=xml')).status).toBe(422);
  });
});
