import { desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  giftBoxCompositions,
  inventoryItems,
  inventoryMovements,
  mediaAssets,
  products,
} from '@/db/schema';
import {
  adminRequest,
  problemOf,
  signedIn,
  withId,
  createStaffEnv,
  type StaffEnv,
} from '../../helpers/staff';

const BASE = '/api/v1/admin/packaging';

let env: StaffEnv;
let writer: { cookie: string };
let reader: { cookie: string };
let nobody: { cookie: string };
let stocker: { id: string; cookie: string };

beforeAll(async () => {
  env = await createStaffEnv();
  writer = await signedIn(env, 'Pack Writer', ['catalog.read', 'catalog.write']);
  reader = await signedIn(env, 'Pack Reader', ['catalog.read']);
  nobody = await signedIn(env, 'Pack Nobody', ['orders.read']);
  stocker = await signedIn(env, 'Pack Stocker', ['inventory.read', 'inventory.adjust']);
});
afterAll(async () => {
  await env.close();
});

interface PackagingJson {
  id: string;
  sku: string;
  capacitySlots: number;
  priceMinor: number;
  status: string;
  builderVisible: boolean;
  mediaIds: string[];
  translations: {
    az: { name: string; description: string | null } | null;
    en: { name: string; description: string | null } | null;
  };
  stock: { itemId: string; onHand: number; reserved: number; available: number } | null;
  version: number;
}

type Handler = (request: Request, ctx?: never) => Promise<Response>;

function send(
  handler: Handler,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  opts: { cookie: string; id?: string; body?: unknown; ifMatch?: number; query?: string },
): Promise<Response> {
  const path = `${BASE}${opts.id ? `/${opts.id}` : ''}${opts.query ?? ''}`;
  const request = adminRequest(path, {
    method,
    cookie: opts.cookie,
    headers: opts.ifMatch === undefined ? {} : { 'if-match': `"${String(opts.ifMatch)}"` },
    ...(method === 'GET' || (opts.body === undefined && method !== 'DELETE')
      ? {}
      : { body: opts.body ?? {} }),
  });
  return opts.id ? handler(request, withId(opts.id) as never) : handler(request);
}

let n = 0;
const sku = (p = 'BOX') => `${p}-${Date.now().toString(36)}-${++n}`;

const create = (body: Record<string, unknown>, cookie = writer.cookie) =>
  send(env.packaging.packagingCreate, 'POST', { cookie, body });

const baseBody = (extra: Record<string, unknown> = {}) => ({
  sku: sku(),
  capacitySlots: 6,
  priceMinor: 1500,
  translations: { az: { name: 'Qutu' } },
  ...extra,
});

async function make(extra: Record<string, unknown> = {}): Promise<PackagingJson> {
  const res = await create(baseBody(extra));
  if (res.status !== 201) throw new Error(`create failed ${res.status}`);
  return (await res.json()) as PackagingJson;
}

const patch = (p: PackagingJson, body: unknown, ifMatch: number | null = p.version) =>
  send(env.packaging.packagingPatch, 'PATCH', {
    cookie: writer.cookie,
    id: p.id,
    body,
    ...(ifMatch === null ? {} : { ifMatch }),
  });
const del = (p: PackagingJson, ifMatch: number | null = p.version) =>
  send(env.packaging.packagingDelete, 'DELETE', {
    cookie: writer.cookie,
    id: p.id,
    ...(ifMatch === null ? {} : { ifMatch }),
  });

async function expectProblem(res: Response, status: number, type: string) {
  const p = await problemOf(res);
  if (res.status !== status || !p.type.endsWith(`/${type}`)) {
    throw new Error(`expected ${status} ${type}, got ${res.status} ${JSON.stringify(p)}`);
  }
  return p;
}

const auditOf = async (action: string, id: string) =>
  (
    await env.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, action))
      .orderBy(desc(auditLog.at))
  ).filter((r) => r.entityId === id);

async function insertMedia(): Promise<string> {
  const [m] = await env.handle.db
    .insert(mediaAssets)
    .values({
      mime: 'image/png',
      width: 400,
      height: 400,
      bytes: 1000,
      sha256: Buffer.alloc(32, ++n),
    })
    .returning({ id: mediaAssets.id });
  if (!m) throw new Error('media insert failed');
  return m.id;
}

describe('admin packaging options', () => {
  it('creates with translations, stock row, ETag, Location and one audit row', async () => {
    const media = await insertMedia();
    const res = await create(
      baseBody({
        translations: {
          az: { name: 'Hədiyyə qutusu', description: 'Böyük' },
          en: { name: 'Gift box' },
        },
        mediaIds: [media],
        primaryMediaId: media,
      }),
    );
    expect(res.status).toBe(201);
    const p = (await res.json()) as PackagingJson;
    expect(p.status).toBe('draft');
    expect(p.builderVisible).toBe(false);
    expect(p.translations.az).toEqual({ name: 'Hədiyyə qutusu', description: 'Böyük' });
    expect(p.translations.en?.name).toBe('Gift box');
    expect(p.mediaIds).toEqual([media]);
    expect(p.stock).toMatchObject({ onHand: 0, reserved: 0, available: 0 });
    expect(res.headers.get('etag')).toBe(`"${p.version}"`);
    expect(res.headers.get('location')).toBe(`${BASE}/${p.id}`);
    const audit = await auditOf('packaging.create', p.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.permission).toBe('catalog.write');
  });

  it('GET one and list (filters by status and q)', async () => {
    const p = await make({ status: 'active' });
    const one = await send(env.packaging.packagingGet, 'GET', { cookie: reader.cookie, id: p.id });
    expect(one.status).toBe(200);
    expect(one.headers.get('etag')).toBe(`"${p.version}"`);
    const list = await send(env.packaging.packagingList, 'GET', {
      cookie: reader.cookie,
      query: `?status=active&q=${encodeURIComponent(p.sku.toLowerCase())}`,
    });
    const body = (await list.json()) as { items: PackagingJson[]; nextCursor: null };
    expect(body.items.map((i) => i.id)).toEqual([p.id]);
    const missing = await send(env.packaging.packagingGet, 'GET', {
      cookie: reader.cookie,
      id: crypto.randomUUID(),
    });
    await expectProblem(missing, 404, 'not-found');
  });

  it('422 on invalid input, unknown keys, bad capacity, and builder visibility without active', async () => {
    for (const bad of [
      baseBody({ extra: true }),
      baseBody({ capacitySlots: 0 }),
      baseBody({ capacitySlots: 101 }),
      baseBody({ priceMinor: -1 }),
      baseBody({ sku: 'a b' }),
      baseBody({ status: 'live' }),
      baseBody({ translations: { az: { name: '' } } }),
      { sku: sku(), capacitySlots: 3, priceMinor: 1 },
    ]) {
      await expectProblem(await create(bad), 422, 'validation');
    }
    const p = await expectProblem(
      await create(baseBody({ builderVisible: true })),
      422,
      'validation',
    );
    expect(p.errors?.[0]).toMatchObject({ pointer: '/body/builderVisible' });
  });

  it('422 for an unknown media asset', async () => {
    const res = await create(baseBody({ mediaIds: [crypto.randomUUID()] }));
    const p = await expectProblem(res, 422, 'validation');
    expect(p.errors?.[0]).toMatchObject({ code: 'media-not-found' });
  });

  it('a duplicate sku is 409 sku-taken, case-insensitively, on create and patch', async () => {
    const a = await make({ sku: sku('DUP') });
    const dup = await create(baseBody({ sku: a.sku.toLowerCase() }));
    const p = await expectProblem(dup, 409, 'conflict');
    expect(p.errors?.[0]).toMatchObject({ pointer: '/body/sku', code: 'sku-taken' });
    const b = await make();
    await expectProblem(await patch(b, { sku: a.sku.toUpperCase() }), 409, 'conflict');
  });

  it('patch updates fields, bumps the version, audits before/after', async () => {
    const p = await make();
    const res = await patch(p, {
      capacitySlots: 12,
      status: 'active',
      builderVisible: true,
      translations: { az: { description: 'Yeni' }, en: { name: 'Box' } },
    });
    expect(res.status).toBe(200);
    const next = (await res.json()) as PackagingJson;
    expect(next).toMatchObject({ capacitySlots: 12, status: 'active', builderVisible: true });
    expect(next.version).toBeGreaterThan(p.version);
    expect(next.translations.az).toEqual({ name: 'Qutu', description: 'Yeni' });
    expect(next.translations.en?.name).toBe('Box');
    expect(res.headers.get('etag')).toBe(`"${next.version}"`);
    expect(await auditOf('packaging.update', p.id)).toHaveLength(1);

    const removed = await patch(next, { translations: { en: null } });
    expect(((await removed.json()) as PackagingJson).translations.en).toBeNull();
  });

  it('deactivating a builder-visible option without clearing the flag is 422', async () => {
    const p = await make({ status: 'active', builderVisible: true });
    await expectProblem(await patch(p, { status: 'archived' }), 422, 'validation');
    const ok = await patch(p, { status: 'archived', builderVisible: false });
    expect(ok.status).toBe(200);
  });

  it('a new locale through patch needs a name; empty patch is 422', async () => {
    const p = await make();
    await expectProblem(
      await patch(p, { translations: { en: { description: 'x' } } }),
      422,
      'validation',
    );
    await expectProblem(await patch(p, {}), 422, 'validation');
  });

  it('stale or missing If-Match: 412 version-mismatch / 422; no change is applied', async () => {
    const p = await make();
    const ok = await patch(p, { priceMinor: 2000 });
    expect(ok.status).toBe(200);
    await expectProblem(await patch(p, { priceMinor: 9999 }), 412, 'version-mismatch');
    await expectProblem(await patch(p, { priceMinor: 9999 }, null), 422, 'validation');
    await expectProblem(await del(p), 412, 'version-mismatch');
    const now = (await (
      await send(env.packaging.packagingGet, 'GET', { cookie: reader.cookie, id: p.id })
    ).json()) as PackagingJson;
    expect(now.priceMinor).toBe(2000);
  });

  it('403 without the permission; 401 anonymous; read-only user cannot write', async () => {
    const p = await make();
    await expectProblem(await create(baseBody(), reader.cookie), 403, 'forbidden');
    await expectProblem(await create(baseBody(), nobody.cookie), 403, 'forbidden');
    await expectProblem(
      await send(env.packaging.packagingList, 'GET', { cookie: nobody.cookie }),
      403,
      'forbidden',
    );
    const anon = await send(env.packaging.packagingGet, 'GET', { cookie: '', id: p.id });
    expect(anon.status).toBe(401);
    const roPatch = await send(env.packaging.packagingPatch, 'PATCH', {
      cookie: reader.cookie,
      id: p.id,
      body: { priceMinor: 1 },
      ifMatch: p.version,
    });
    await expectProblem(roPatch, 403, 'forbidden');
  });

  it('deletes an unused option with its zero stock row (204) and audits it', async () => {
    const p = await make();
    const itemId = p.stock?.itemId as string;
    const res = await del(p);
    expect(res.status).toBe(204);
    const gone = await send(env.packaging.packagingGet, 'GET', { cookie: reader.cookie, id: p.id });
    expect(gone.status).toBe(404);
    const items = await env.handle.db
      .select()
      .from(inventoryItems)
      .where(eq(inventoryItems.id, itemId));
    expect(items).toHaveLength(0);
    expect(await auditOf('packaging.delete', p.id)).toHaveLength(1);
  });

  it('cannot delete a packaging option used by a gift box composition (409 in-use)', async () => {
    const p = await make();
    const [product] = await env.handle.db
      .insert(products)
      .values({ kind: 'gift_box' })
      .returning({ id: products.id });
    await env.handle.db
      .insert(giftBoxCompositions)
      .values({ productId: product?.id as string, packagingOptionId: p.id });
    const res = await del(p);
    const problem = await expectProblem(res, 409, 'conflict');
    expect(problem.errors?.[0]).toMatchObject({ code: 'in-use' });
    expect(
      (await send(env.packaging.packagingGet, 'GET', { cookie: reader.cookie, id: p.id })).status,
    ).toBe(200);
  });

  it('cannot delete a packaging option holding stock or ledger history (409 in-use)', async () => {
    const stocked = await make();
    await env.handle.db
      .update(inventoryItems)
      .set({ onHand: 5 })
      .where(eq(inventoryItems.id, stocked.stock?.itemId as string));
    await expectProblem(await del(stocked), 409, 'conflict');

    const ledger = await make();
    await env.handle.db.insert(inventoryMovements).values({
      inventoryItemId: ledger.stock?.itemId as string,
      type: 'adjustment',
      deltaOnHand: 1,
      deltaReserved: 0,
      onHandAfter: 1,
      reservedAfter: 0,
      reason: 'test',
    });
    await expectProblem(await del(ledger), 409, 'conflict');
    expect(
      (await send(env.packaging.packagingGet, 'GET', { cookie: reader.cookie, id: ledger.id }))
        .status,
    ).toBe(200);
  });
});

describe('packaging stock through the inventory endpoints', () => {
  const adjust = (itemId: string, body: unknown, key = crypto.randomUUID()) =>
    (env.inventory.inventoryAdjust as Handler)(
      adminRequest(`/api/v1/admin/inventory/${itemId}/adjustments`, {
        cookie: stocker.cookie,
        body,
        headers: { 'idempotency-key': key },
      }),
      { params: Promise.resolve({ itemId }) } as never,
    );

  it('lists the packaging item and adjusts it (audited, reason required, never negative)', async () => {
    const created = await create(baseBody());
    const p = (await created.json()) as PackagingJson;
    const itemId = p.stock?.itemId as string;

    const listed = await env.inventory.inventoryList(
      adminRequest(`/api/v1/admin/inventory?q=${encodeURIComponent(p.sku)}`, {
        method: 'GET',
        cookie: stocker.cookie,
      }),
    );
    expect(listed.status).toBe(200);
    const rows = ((await listed.json()) as { items: Record<string, unknown>[] }).items;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: itemId,
      variantId: null,
      productId: null,
      sku: p.sku,
      onHand: 0,
    });

    const ok = await adjust(itemId, { delta: 7, reason: 'Boxes delivered' });
    expect(ok.status).toBe(201);
    const body = (await ok.json()) as { item: { onHand: number; sku: string } };
    expect(body.item).toMatchObject({ onHand: 7, sku: p.sku });
    const [audit] = await env.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, itemId))
      .orderBy(desc(auditLog.at))
      .limit(1);
    expect(audit?.action).toBe('inventory.adjust');

    expect((await adjust(itemId, { delta: -8, reason: 'Too many' })).status).toBeGreaterThanOrEqual(
      400,
    );
    expect((await adjust(itemId, { delta: 1, reason: '' })).status).toBe(422);
  });
});
