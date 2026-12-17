import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, coupons, promotionRedemptions, promotions } from '@/db/schema';
import type {
  AdminCouponView,
  AdminPromotionUsageView,
  AdminPromotionView,
} from '@/contracts/admin-promotions';
import {
  adminRequest,
  createStaffEnv,
  problemOf,
  signedIn,
  withId,
  type StaffEnv,
} from '../../helpers/staff';

let env: StaffEnv;
let reader: { id: string; cookie: string };
let writer: { id: string; cookie: string };

const db = () => env.handle.db;
const routes = () => env.promotions;
const BASE = '/api/v1/admin/promotions';

const create = (body: unknown, cookie = writer.cookie) =>
  routes().create(adminRequest(BASE, { cookie, body }));
const list = (query = '', cookie = reader.cookie) =>
  routes().list(adminRequest(`${BASE}${query}`, { cookie }));
const get = (id: string, cookie = reader.cookie) =>
  routes().get(adminRequest(`${BASE}/${id}`, { cookie }), withId(id) as never);
const patch = (id: string, body: unknown, cookie = writer.cookie) =>
  routes().update(
    adminRequest(`${BASE}/${id}`, { method: 'PATCH', cookie, body }),
    withId(id) as never,
  );
const schedule = (id: string, body: unknown, cookie = writer.cookie) =>
  routes().schedule(adminRequest(`${BASE}/${id}/schedule`, { cookie, body }), withId(id) as never);
const targets = (id: string, body: unknown, cookie = writer.cookie) =>
  routes().targets(
    adminRequest(`${BASE}/${id}/targets`, { method: 'PUT', cookie, body }),
    withId(id) as never,
  );
const addCoupon = (id: string, body: unknown, cookie = writer.cookie) =>
  routes().couponCreate(
    adminRequest(`${BASE}/${id}/coupons`, { cookie, body }),
    withId(id) as never,
  );
const disableCoupon = (id: string, couponId: string, cookie = writer.cookie) =>
  routes().couponDisable(
    adminRequest(`${BASE}/${id}/coupons/${couponId}/disable`, { cookie, body: {} }),
    { params: Promise.resolve({ id, couponId }) } as never,
  );
const usage = (id: string, cookie = reader.cookie) =>
  routes().usage(adminRequest(`${BASE}/${id}/usage`, { cookie }), withId(id) as never);

const draftBody = (over: Record<string, unknown> = {}) => ({
  name: 'Winter sale',
  kind: 'order_percent',
  value: 1000,
  startsAt: '2027-01-01T00:00:00Z',
  endsAt: '2027-02-01T00:00:00Z',
  ...over,
});

async function newPromotion(over: Record<string, unknown> = {}) {
  const res = await create(draftBody(over));
  expect(res.status).toBe(201);
  return (await res.json()) as AdminPromotionView;
}
const auditFor = async (action: string, id?: string) =>
  (await db().select().from(auditLog)).filter(
    (a) => a.action === action && (id === undefined || a.entityId === id),
  );

let orderSeq = 0;
async function seedOrder(discount: number, total: number): Promise<{ id: string; number: string }> {
  const number = `MG-2026-${String(900000 + ++orderSeq)}`;
  const subtotal = total + discount;
  return db().transaction(async (tx) => {
    const first = async (q: ReturnType<typeof sql>) =>
      ((await tx.execute(q)) as unknown as { rows: { id: string }[] }).rows[0]!.id;
    const product = await first(
      sql`INSERT INTO products (kind) VALUES ('standard') RETURNING id::text AS id`,
    );
    const variant = await first(
      sql`INSERT INTO product_variants (product_id, product_kind, sku, price_minor) VALUES (${product}, 'standard', ${'PRM-' + number}, ${subtotal}) RETURNING id::text AS id`,
    );
    const id = await first(sql`INSERT INTO orders (number, contact_email, contact_phone,
      contact_name, payment_status, payment_method, subtotal_minor, discount_minor, delivery_minor,
      tax_minor, total_minor, is_test, terms_accepted_at, locale, requires_age_check)
      VALUES (${number}, 'buyer@example.com', '+994501234567', 'Private Name', 'initiated', 'online',
      ${subtotal}, ${discount}, 0, 0, ${total}, true, now(), 'az', false)
      RETURNING id::text AS id`);
    await tx.execute(sql`INSERT INTO order_lines (order_id, type, variant_id, name_snapshot,
      sku_snapshot, unit_price_minor, quantity, line_discount_minor, age_restricted)
      VALUES (${id}, 'variant', ${variant}, 'n', 's', ${subtotal}, 1, ${discount}, false)`);
    return { id, number };
  });
}
async function redeem(promotionId: string, state: string, discount: number, couponId?: string) {
  const o = await seedOrder(discount, 5000);
  await db()
    .insert(promotionRedemptions)
    .values({
      promotionId,
      orderId: o.id,
      state,
      couponId: couponId ?? null,
      ...(state === 'counted' ? { countedAt: new Date() } : {}),
      ...(state === 'released' ? { releasedAt: new Date() } : {}),
    });
  return o;
}

beforeAll(async () => {
  env = await createStaffEnv();
  reader = await signedIn(env, 'Promo reader', ['promotions.read']);
  writer = await signedIn(env, 'Promo writer', ['promotions.write']);
});
afterAll(async () => {
  await env.close();
});

describe('permissions', () => {
  it('gates every endpoint by promotions.read / promotions.write', async () => {
    const p = await newPromotion();
    expect((await list('', '')).status).toBe(401);
    expect((await create(draftBody(), '')).status).toBe(401);
    expect((await list('', writer.cookie)).status).toBe(403);
    expect((await get(p.id, writer.cookie)).status).toBe(403);
    expect((await usage(p.id, writer.cookie)).status).toBe(403);
    expect((await create(draftBody(), reader.cookie)).status).toBe(403);
    expect((await patch(p.id, { version: 1, name: 'x' }, reader.cookie)).status).toBe(403);
    expect((await schedule(p.id, {}, reader.cookie)).status).toBe(403);
    expect((await addCoupon(p.id, {}, reader.cookie)).status).toBe(403);
    expect((await auditFor('promotion.update', p.id)).length).toBe(0);
  });
});

describe('create and validate', () => {
  it('creates a draft, audits it and returns it from list and get', async () => {
    const p = await newPromotion({ name: 'Zimistan Aktsiyası' });
    expect(p).toMatchObject({ status: 'draft', version: 1, value: 1000, kind: 'order_percent' });
    expect((await auditFor('promotion.create', p.id)).length).toBe(1);
    const found = (await (await list('?q=zimistan&status=draft')).json()) as {
      items: { id: string }[];
    };
    expect(found.items.map((i) => i.id)).toEqual([p.id]);
    expect(((await (await list('?q=%25%25')).json()) as { items: unknown[] }).items).toEqual([]);
    expect(((await (await get(p.id)).json()) as AdminPromotionView).id).toBe(p.id);
  });

  it('rejects bad shapes with problem+json 422 and writes nothing', async () => {
    const before = (await db().select().from(promotions)).length;
    const bad: Record<string, unknown>[] = [
      { value: 10001 },
      { value: 0 },
      { kind: 'free_delivery' },
      { kind: 'order_fixed', value: -5 },
      { endsAt: '2026-12-01T00:00:00Z' },
      { name: '   ' },
      { usageLimitTotal: 0 },
      { extra: true },
    ];
    for (const over of bad) {
      const res = await create(draftBody(over));
      expect(res.status, JSON.stringify(over)).toBe(422);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
    }
    expect((await db().select().from(promotions)).length).toBe(before);
    expect((await get(crypto.randomUUID())).status).toBe(404);
    expect((await get('not-a-uuid')).status).toBe(422);
  });
});

describe('active-promotion edit restrictions', () => {
  it('allows only name, end, limits and archive once active', async () => {
    const p = await newPromotion();
    const on = await patch(p.id, { version: 1, status: 'active' });
    expect(on.status).toBe(200);
    expect(((await on.json()) as AdminPromotionView).version).toBe(2);

    for (const body of [
      { version: 2, value: 500 },
      { version: 2, kind: 'order_fixed' },
      { version: 2, minOrderMinor: 100 },
      { version: 2, isAutomatic: true },
      { version: 2, status: 'active' },
    ]) {
      const res = await patch(p.id, body);
      expect(res.status, JSON.stringify(body)).toBe(409);
      expect((await problemOf(res)).type).toContain('invalid-state-transition');
    }
    expect(
      (await schedule(p.id, { version: 2, startsAt: '2027-01-02T00:00:00Z', endsAt: null })).status,
    ).toBe(409);

    const ok = await patch(p.id, {
      version: 2,
      name: 'Renamed',
      endsAt: '2027-03-01T00:00:00Z',
      usageLimitTotal: 10,
    });
    expect(ok.status).toBe(200);
    const row = (await ok.json()) as AdminPromotionView;
    expect(row).toMatchObject({ name: 'Renamed', usageLimitTotal: 10, version: 3 });
    expect((await auditFor('promotion.update', p.id)).length).toBe(2);
  });

  it('refuses a stale version with 412', async () => {
    const p = await newPromotion();
    expect((await patch(p.id, { version: 1, name: 'A' })).status).toBe(200);
    const stale = await patch(p.id, { version: 1, name: 'B' });
    expect(stale.status).toBe(412);
  });

  it('activates a product promotion only after targets are set', async () => {
    const p = await newPromotion({ kind: 'product_percent', value: 500 });
    expect((await patch(p.id, { version: 1, status: 'active' })).status).toBe(409);
    expect((await targets(p.id, { version: 1, productIds: [], categoryIds: [] })).status).toBe(422);
    const unknown = await targets(p.id, {
      version: 1,
      productIds: [crypto.randomUUID()],
      categoryIds: [],
    });
    expect(unknown.status).toBe(422);
    const prod = (await db().execute(
      sql`INSERT INTO products (kind) VALUES ('standard') RETURNING id::text AS id`,
    )) as unknown as { rows: { id: string }[] };
    const productId = prod.rows[0]!.id;
    const set = await targets(p.id, {
      version: 1,
      productIds: [productId, productId],
      categoryIds: [],
    });
    expect(set.status).toBe(200);
    const view = (await set.json()) as AdminPromotionView;
    expect(view.productIds).toEqual([productId]);
    expect((await patch(p.id, { version: view.version, status: 'active' })).status).toBe(200);
    expect(
      (await targets(p.id, { version: 3, productIds: [productId], categoryIds: [] })).status,
    ).toBe(409);
    expect((await auditFor('promotion.targets.set', p.id)).length).toBe(1);
  });

  it('reschedules a draft and validates the period', async () => {
    const p = await newPromotion();
    expect(
      (
        await schedule(p.id, {
          version: 1,
          startsAt: '2027-05-01T00:00:00Z',
          endsAt: '2027-04-01T00:00:00Z',
        })
      ).status,
    ).toBe(422);
    const ok = await schedule(p.id, { version: 1, startsAt: '2027-05-01T00:00:00Z', endsAt: null });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as AdminPromotionView).startsAt).toBe('2027-05-01T00:00:00.000Z');
    expect((await auditFor('promotion.schedule', p.id)).length).toBe(1);
  });
});

describe('coupons', () => {
  it('normalises codes to upper case and keeps them unique case-insensitively', async () => {
    const p = await newPromotion();
    const other = await newPromotion();
    const a = await addCoupon(p.id, { code: ' winter-10 ' });
    expect(a.status).toBe(201);
    expect(((await a.json()) as AdminCouponView).code).toBe('WINTER-10');
    for (const code of ['winter-10', 'WINTER-10', 'Winter-10']) {
      const dup = await addCoupon(other.id, { code });
      expect(dup.status, code).toBe(409);
      expect((await problemOf(dup)).type).toContain('conflict');
    }
    expect((await addCoupon(p.id, { code: 'a b' })).status).toBe(422);
    expect((await addCoupon(p.id, { code: 'ab' })).status).toBe(422);
    expect((await db().select().from(coupons).where(eq(coupons.code, 'WINTER-10'))).length).toBe(1);
  });

  it('generates a code, disables idempotently and audits without the code', async () => {
    const p = await newPromotion();
    const res = await addCoupon(p.id, {});
    expect(res.status).toBe(201);
    const c = (await res.json()) as AdminCouponView;
    expect(c.code).toMatch(/^[A-Z0-9]{10}$/);
    const entry = (await auditFor('coupon.create', c.id))[0]!;
    expect(JSON.stringify(entry)).not.toContain(c.code);

    const off = await disableCoupon(p.id, c.id);
    expect(((await off.json()) as AdminCouponView).status).toBe('disabled');
    expect((await disableCoupon(p.id, c.id)).status).toBe(200);
    expect((await auditFor('coupon.disable', c.id)).length).toBe(1);
    expect((await disableCoupon(p.id, crypto.randomUUID())).status).toBe(404);
    expect((await disableCoupon((await newPromotion()).id, c.id)).status).toBe(404);
  });
});

describe('usage report and archive', () => {
  it('reports real counts and discount sums with no customer data', async () => {
    const p = await newPromotion();
    const c = (await (await addCoupon(p.id, { code: 'USAGE1' })).json()) as AdminCouponView;
    await redeem(p.id, 'counted', 700, c.id);
    await redeem(p.id, 'counted', 300);
    await redeem(p.id, 'reserved', 200);
    await redeem(p.id, 'released', 900);
    const res = await usage(p.id);
    expect(res.status).toBe(200);
    const body = (await res.json()) as AdminPromotionUsageView;
    expect(body).toMatchObject({
      reserved: 1,
      counted: 2,
      released: 1,
      discountCounted: { amountMinor: 1000 },
      discountReserved: { amountMinor: 200 },
      ordersCapped: false,
    });
    expect(body.orders.length).toBe(4);
    expect(body.orders.filter((o) => o.couponCode === 'USAGE1').length).toBe(1);
    const text = JSON.stringify(body);
    expect(text).not.toContain('buyer@example.com');
    expect(text).not.toContain('Private Name');
    expect(text).not.toContain('customer');
    expect((await usage(crypto.randomUUID())).status).toBe(404);
  });

  it('archives a promotion that has redemptions and keeps them', async () => {
    const p = await newPromotion();
    expect((await patch(p.id, { version: 1, status: 'active' })).status).toBe(200);
    await redeem(p.id, 'counted', 100);
    const res = await patch(p.id, { version: 2, status: 'archived' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as AdminPromotionView).status).toBe('archived');
    expect((await auditFor('promotion.archive', p.id)).length).toBe(1);
    expect(
      (
        await db()
          .select()
          .from(promotionRedemptions)
          .where(eq(promotionRedemptions.promotionId, p.id))
      ).length,
    ).toBe(1);
    expect((await patch(p.id, { version: 3, name: 'again' })).status).toBe(409);
    expect((await addCoupon(p.id, { code: 'LATE1' })).status).toBe(409);
    expect(((await (await usage(p.id)).json()) as AdminPromotionUsageView).counted).toBe(1);
  });
});
