import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  inventoryItems,
  inventoryMovements,
  productTranslations,
  productVariants,
  products,
  storeSettings,
} from '@/db/schema';
import type {
  InventoryAdjustmentDto,
  InventoryItemDto,
  InventoryMovementDto,
} from '@/contracts/inventory-admin';
import type { Page } from '@/contracts/staff-admin';
import { createInventoryItem } from '@/server/inventory';
import {
  adminRequest,
  createStaffEnv,
  problemOf,
  signedIn,
  type StaffEnv,
} from '../../helpers/staff';

const INV = '/api/v1/admin/inventory';
type Handler = (request: Request, ctx?: never) => Promise<Response>;

let env: StaffEnv;
let adjuster: Awaited<ReturnType<typeof signedIn>>;
let reader: Awaited<ReturnType<typeof signedIn>>;
let counter = 0;
const key = () => crypto.randomUUID();

beforeAll(async () => {
  env = await createStaffEnv();
  adjuster = await signedIn(env, 'Inv Adjuster', ['inventory.read', 'inventory.adjust']);
  reader = await signedIn(env, 'Inv Reader', ['inventory.read']);
  await env.handle.db
    .insert(storeSettings)
    .values({ key: 'inventory.low_stock_default', value: 5 })
    .onConflictDoUpdate({ target: storeSettings.key, set: { value: 5 } });
});
afterAll(async () => {
  await env.close();
});

async function stockOf(itemId: string) {
  const [row] = await env.handle.db
    .select()
    .from(inventoryItems)
    .where(eq(inventoryItems.id, itemId));
  return row;
}

async function ledgerOf(itemId: string) {
  return env.handle.db
    .select()
    .from(inventoryMovements)
    .where(eq(inventoryMovements.inventoryItemId, itemId));
}

/** Seeds a product, one variant and its stock row with the given quantities. */
async function seed(
  o: { onHand?: number; reserved?: number; threshold?: number; name?: string } = {},
) {
  const db = env.handle.db;
  const n = ++counter;
  const [product] = await db.insert(products).values({ kind: 'standard' }).returning();
  if (!product) throw new Error('no product');
  await db.insert(productTranslations).values({
    productId: product.id,
    locale: 'az',
    name: o.name ?? `Mehsul ${n}`,
    slug: `mehsul-inv-${n}`,
  });
  const [variant] = await db
    .insert(productVariants)
    .values({ productId: product.id, productKind: 'standard', sku: `INV-${n}`, priceMinor: 1000 })
    .returning();
  if (!variant) throw new Error('no variant');
  const itemId = await createInventoryItem(db, variant.id);
  await db
    .update(inventoryItems)
    .set({
      onHand: o.onHand ?? 0,
      reserved: o.reserved ?? 0,
      lowStockThreshold: o.threshold ?? null,
    })
    .where(eq(inventoryItems.id, itemId));
  return { itemId, sku: `INV-${n}` };
}

const list = (qs: string, cookie = reader.cookie) =>
  env.inventory.inventoryList(adminRequest(`${INV}${qs}`, { method: 'GET', cookie }));
const movements = (itemId: string, qs = '', cookie = reader.cookie) =>
  (env.inventory.inventoryMovements as Handler)(
    adminRequest(`${INV}/${itemId}/movements${qs}`, { method: 'GET', cookie }),
    { params: Promise.resolve({ itemId }) } as never,
  );
const adjust = (itemId: string, body: unknown, o: { cookie?: string; key?: string | null } = {}) =>
  (env.inventory.inventoryAdjust as Handler)(
    adminRequest(`${INV}/${itemId}/adjustments`, {
      cookie: o.cookie ?? adjuster.cookie,
      body,
      headers: o.key === null ? {} : { 'idempotency-key': o.key ?? key() },
    }),
    { params: Promise.resolve({ itemId }) } as never,
  );

describe('POST /admin/inventory/{itemId}/adjustments', () => {
  it('adjusts stock, writes the movement and the audit row', async () => {
    const { itemId } = await seed({ onHand: 10, reserved: 3 });
    const res = await adjust(itemId, { delta: 5, reason: 'Delivery received' });
    expect(res.status).toBe(201);
    const body = (await res.json()) as InventoryAdjustmentDto;
    expect(body.item).toMatchObject({ onHand: 15, reserved: 3, available: 12, version: 3 });
    expect(body.movement).toMatchObject({
      type: 'adjustment',
      deltaOnHand: 5,
      deltaReserved: 0,
      onHandAfter: 15,
      reservedAfter: 3,
      reason: 'Delivery received',
      staffUserId: adjuster.id,
    });
    const rows = await env.handle.db.select().from(auditLog).where(eq(auditLog.entityId, itemId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'inventory.adjust',
      permission: 'inventory.adjust',
      before: { onHand: 10, reserved: 3 },
      after: { onHand: 15, reserved: 3 },
    });
  });

  it('allows going down to the reserved quantity, refuses below it with 409 below-reserved', async () => {
    const { itemId } = await seed({ onHand: 10, reserved: 4 });
    expect((await adjust(itemId, { delta: -6, reason: 'Damaged goods' })).status).toBe(201);
    const res = await adjust(itemId, { delta: -1, reason: 'Damaged goods' });
    expect(res.status).toBe(409);
    const p = await problemOf(res);
    expect(p.type.endsWith('/conflict')).toBe(true);
    expect(p.errors?.[0]?.code).toBe('below-reserved');
    expect(await stockOf(itemId)).toMatchObject({ onHand: 4, reserved: 4 });
    expect(await ledgerOf(itemId)).toHaveLength(1);
  });

  it('a refused adjustment does not consume its Idempotency-Key', async () => {
    const { itemId } = await seed({ onHand: 2 });
    const k = key();
    const first = await adjust(itemId, { delta: -5, reason: 'Stock count' }, { key: k });
    expect(first.status).toBe(409);
    const retry = await adjust(itemId, { delta: -5, reason: 'Stock count' }, { key: k });
    expect(retry.status).toBe(409);
    expect((await problemOf(retry)).errors?.[0]?.code).toBe('below-reserved');
  });

  it('replays the stored response for the same key and body, applying the change once', async () => {
    const { itemId } = await seed({ onHand: 1 });
    const k = key();
    const first = await adjust(itemId, { delta: 4, reason: 'Delivery received' }, { key: k });
    const again = await adjust(itemId, { delta: 4, reason: 'Delivery received' }, { key: k });
    expect(first.status).toBe(201);
    expect(first.headers.get('idempotent-replay')).toBeNull();
    expect(again.status).toBe(201);
    expect(again.headers.get('idempotent-replay')).toBe('true');
    expect(await again.json()).toEqual(await first.json());
    expect((await stockOf(itemId))?.onHand).toBe(5);
    expect(await ledgerOf(itemId)).toHaveLength(1);
  });

  it('rejects the same key with a different body', async () => {
    const { itemId } = await seed({ onHand: 1 });
    const k = key();
    const ok = await adjust(itemId, { delta: 1, reason: 'Delivery received' }, { key: k });
    expect(ok.status).toBe(201);
    const res = await adjust(itemId, { delta: 2, reason: 'Delivery received' }, { key: k });
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect((await problemOf(res)).type.endsWith('/idempotency-key-reused')).toBe(true);
    expect((await stockOf(itemId))?.onHand).toBe(2);
  });

  it('requires a well-formed Idempotency-Key', async () => {
    const { itemId } = await seed({ onHand: 1 });
    const missing = await adjust(itemId, { delta: 1, reason: 'Delivery received' }, { key: null });
    expect(missing.status).toBe(422);
    expect((await problemOf(missing)).errors?.[0]).toMatchObject({
      pointer: '/headers/idempotency-key',
      code: 'required',
    });
    const bad = await adjust(itemId, { delta: 1, reason: 'Delivery received' }, { key: 'abc' });
    expect(bad.status).toBe(422);
    expect((await stockOf(itemId))?.onHand).toBe(1);
  });

  it.each([
    ['zero delta', { delta: 0, reason: 'Stock count' }],
    ['delta above the limit', { delta: 100_001, reason: 'Stock count' }],
    ['delta below the limit', { delta: -100_001, reason: 'Stock count' }],
    ['fractional delta', { delta: 1.5, reason: 'Stock count' }],
    ['string delta', { delta: '5', reason: 'Stock count' }],
    ['short reason', { delta: 1, reason: 'ab' }],
    ['blank reason', { delta: 1, reason: '    ' }],
    ['long reason', { delta: 1, reason: 'x'.repeat(301) }],
    ['missing reason', { delta: 1 }],
    ['unknown field', { delta: 1, reason: 'Stock count', onHand: 99 }],
  ])('validates the body: %s', async (_name, body) => {
    const { itemId } = await seed({ onHand: 5 });
    const res = await adjust(itemId, body);
    expect(res.status).toBe(422);
    expect((await stockOf(itemId))?.onHand).toBe(5);
  });

  it('accepts the boundary values', async () => {
    const { itemId } = await seed({ onHand: 0 });
    expect((await adjust(itemId, { delta: 100_000, reason: 'abc' })).status).toBe(201);
    expect((await adjust(itemId, { delta: -100_000, reason: 'x'.repeat(300) })).status).toBe(201);
  });

  it('answers 404 for an unknown item and 422 for a malformed id', async () => {
    const unknown = await adjust(crypto.randomUUID(), { delta: 1, reason: 'Stock count' });
    expect(unknown.status).toBe(404);
    expect((await adjust('not-a-uuid', { delta: 1, reason: 'Stock count' })).status).toBe(422);
  });

  it('is denied without inventory.adjust (403) and without a session (401)', async () => {
    const { itemId } = await seed({ onHand: 1 });
    const body = { delta: 1, reason: 'Stock count' };
    expect((await adjust(itemId, body, { cookie: reader.cookie })).status).toBe(403);
    expect((await adjust(itemId, body, { cookie: '' })).status).toBe(401);
    expect((await stockOf(itemId))?.onHand).toBe(1);
  });
});

describe('GET /admin/inventory', () => {
  it('lists items with SKU, name, quantities and the effective threshold', async () => {
    const { itemId, sku } = await seed({ onHand: 8, reserved: 2, name: 'Zeytun yagi' });
    const res = await list(`?q=${encodeURIComponent('zeytun yagi')}`);
    expect(res.status).toBe(200);
    const page = (await res.json()) as Page<InventoryItemDto>;
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      id: itemId,
      sku,
      productName: 'Zeytun yagi',
      onHand: 8,
      reserved: 2,
      available: 6,
      lowStockThreshold: null,
      effectiveLowStockThreshold: 5,
      lowStock: false,
    });
    expect(page.nextCursor).toBeNull();
  });

  it('matches by SKU, case-insensitively', async () => {
    const { itemId, sku } = await seed({ onHand: 1 });
    const page = (await (await list(`?q=${sku.toLowerCase()}`)).json()) as Page<InventoryItemDto>;
    expect(page.items.map((i) => i.id)).toEqual([itemId]);
  });

  it('lowStock=true keeps items at or under their threshold (own or global default)', async () => {
    const tag = 'lowfilter';
    const atDefault = await seed({ onHand: 5, name: `${tag} a` });
    const aboveDefault = await seed({ onHand: 6, name: `${tag} b` });
    const reservedDown = await seed({ onHand: 10, reserved: 6, name: `${tag} c` });
    const ownLow = await seed({ onHand: 20, threshold: 25, name: `${tag} d` });
    const ownHigh = await seed({ onHand: 3, threshold: 2, name: `${tag} e` });
    const page = (await (await list(`?q=${tag}&lowStock=true`)).json()) as Page<InventoryItemDto>;
    const ids = page.items.map((i) => i.id).sort();
    expect(ids).toEqual([atDefault.itemId, reservedDown.itemId, ownLow.itemId].sort());
    expect(ids).not.toContain(aboveDefault.itemId);
    expect(ids).not.toContain(ownHigh.itemId);
    expect(page.items.every((i) => i.lowStock)).toBe(true);
    const all = (await (await list(`?q=${tag}`)).json()) as Page<InventoryItemDto>;
    expect(all.items).toHaveLength(5);
  });

  it('pages with a signed cursor and rejects a forged or foreign one', async () => {
    const tag = 'pagetest';
    for (let i = 0; i < 5; i++) await seed({ onHand: i, name: `${tag} ${i}` });
    const first = (await (await list(`?q=${tag}&limit=2`)).json()) as Page<InventoryItemDto>;
    expect(first.items.map((i) => i.available)).toEqual([0, 1]);
    expect(first.nextCursor).not.toBeNull();
    const second = (await (
      await list(`?q=${tag}&limit=2&cursor=${first.nextCursor}`)
    ).json()) as Page<InventoryItemDto>;
    expect(second.items.map((i) => i.available)).toEqual([2, 3]);
    const third = (await (
      await list(`?q=${tag}&limit=2&cursor=${second.nextCursor}`)
    ).json()) as Page<InventoryItemDto>;
    expect(third.items.map((i) => i.available)).toEqual([4]);
    expect(third.nextCursor).toBeNull();
    // The same cursor against another filter set is refused.
    expect((await list(`?q=other&limit=2&cursor=${first.nextCursor}`)).status).toBe(422);
    expect((await list('?cursor=garbage')).status).toBe(422);
  });

  it('rejects unknown or malformed query parameters', async () => {
    expect((await list('?lowStock=yes')).status).toBe(422);
    expect((await list('?limit=0')).status).toBe(422);
    expect((await list('?nope=1')).status).toBe(422);
  });

  it('is denied without inventory.read', async () => {
    const none = await signedIn(env, 'Inv Nobody', ['catalog.read']);
    expect((await list('', none.cookie)).status).toBe(403);
    expect((await list('', '')).status).toBe(401);
  });
});

describe('GET /admin/inventory/{itemId}/movements', () => {
  it('pages the ledger newest first over (at, id)', async () => {
    const { itemId } = await seed({ onHand: 0 });
    for (let i = 1; i <= 5; i++) {
      expect((await adjust(itemId, { delta: i, reason: `Step ${i}` })).status).toBe(201);
    }
    const first = (await (
      await movements(itemId, '?limit=2')
    ).json()) as Page<InventoryMovementDto>;
    expect(first.items.map((m) => m.reason)).toEqual(['Step 5', 'Step 4']);
    expect(first.nextCursor).not.toBeNull();
    const second = (await (
      await movements(itemId, `?limit=2&cursor=${first.nextCursor}`)
    ).json()) as Page<InventoryMovementDto>;
    expect(second.items.map((m) => m.reason)).toEqual(['Step 3', 'Step 2']);
    const third = (await (
      await movements(itemId, `?limit=2&cursor=${second.nextCursor}`)
    ).json()) as Page<InventoryMovementDto>;
    expect(third.items.map((m) => m.reason)).toEqual(['Step 1']);
    expect(third.nextCursor).toBeNull();
    expect(first.items[0]).toMatchObject({ onHandAfter: 15, deltaOnHand: 5, type: 'adjustment' });
  });

  it('refuses a cursor from another item', async () => {
    const a = await seed({ onHand: 0 });
    const b = await seed({ onHand: 0 });
    for (let i = 1; i <= 3; i++) await adjust(a.itemId, { delta: i, reason: `Step ${i}` });
    const page = (await (
      await movements(a.itemId, '?limit=1')
    ).json()) as Page<InventoryMovementDto>;
    expect((await movements(b.itemId, `?cursor=${page.nextCursor}`)).status).toBe(422);
  });

  it('answers 404 for an unknown item and enforces inventory.read', async () => {
    expect((await movements(crypto.randomUUID())).status).toBe(404);
    const none = await signedIn(env, 'Inv Nobody', ['catalog.read']);
    const { itemId } = await seed();
    expect((await movements(itemId, '', none.cookie)).status).toBe(403);
    expect((await movements(itemId, '', '')).status).toBe(401);
  });
});
