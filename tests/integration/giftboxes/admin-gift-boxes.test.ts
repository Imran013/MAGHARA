import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { giftBoxComponents, giftBoxCompositions, products } from '@/db/schema';
import { adminRequest, withId } from '../../helpers/staff';
import {
  adjustStock,
  createCatalogEnv,
  expectProblem,
  getProduct,
  lifecycle,
  makeCategory,
  makePublishable,
  seedMedia,
  uniq,
  auditRows,
  type CatalogEnv,
  type ProductJson,
} from '../catalog-products/helpers';

const BASE = '/api/v1/admin/gift-boxes';

interface BoxJson extends ProductJson {
  composition: {
    packaging: { id: string; status: string; available: number } | null;
    components: {
      id: string;
      variantId: string;
      productId: string;
      quantity: number;
      available: number;
    }[];
  };
  availableUnits: number | null;
}

let c: CatalogEnv;
beforeAll(async () => {
  c = await createCatalogEnv();
});
afterAll(async () => {
  await c.env.close();
});

type Handler = (request: Request, ctx?: never) => Promise<Response>;
function send(
  handler: Handler,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  o: { cookie: string; id?: string; body?: unknown; ifMatch?: number; query?: string },
): Promise<Response> {
  const request = adminRequest(`${BASE}${o.id ? `/${o.id}` : ''}${o.query ?? ''}`, {
    method,
    cookie: o.cookie,
    headers: o.ifMatch === undefined ? {} : { 'if-match': `"${String(o.ifMatch)}"` },
    ...(method === 'GET' ? {} : { body: o.body ?? {} }),
  });
  return o.id ? handler(request, withId(o.id) as never) : handler(request);
}

const R = () => c.env.giftBoxes;
let n = 0;
const sku = () => `GB-${++n}-${Math.random().toString(36).slice(2, 6)}`;

async function makePackaging(extra: Record<string, unknown> = {}) {
  const res = await c.env.packaging.packagingCreate(
    adminRequest('/api/v1/admin/packaging', {
      cookie: c.writer.cookie,
      body: {
        sku: sku(),
        capacitySlots: 6,
        priceMinor: 500,
        status: 'active',
        translations: { az: { name: 'Qutu' } },
        ...extra,
      },
    }),
  );
  if (res.status !== 201) throw new Error(`packaging failed ${res.status}`);
  return (await res.json()) as { id: string; stock: { itemId: string } };
}

/** A published standard product with `stock` units; returns its variant id. */
async function makeComponent(stock = 10, publishIt = true) {
  const p = await makePublishable(c);
  const variant = p.variants[0];
  if (!variant?.inventory) throw new Error('variant has no stock row');
  if (stock > 0) await adjustStock(c, variant.inventory.itemId, stock);
  if (publishIt) {
    const res = await lifecycle(c, c.publisher, p, 'publish');
    if (res.status !== 200) throw new Error(`component publish failed ${res.status}`);
  }
  return { productId: p.id, variantId: variant.id };
}

async function baseBody(extra: Record<string, unknown> = {}) {
  const cat = await makeCategory(c, {}, c.writer);
  const packaging = await makePackaging();
  return {
    sku: sku(),
    priceMinor: 4500,
    packagingOptionId: packaging.id,
    translations: { az: { name: uniq('Qutu ') } },
    categoryIds: [cat.id],
    primaryCategoryId: cat.id,
    media: [await seedMedia(c)],
    ...extra,
  };
}

async function createBox(body: Record<string, unknown>, cookie = c.writer.cookie) {
  return send(R().giftBoxCreate, 'POST', { cookie, body });
}
async function makeBox(extra: Record<string, unknown> = {}): Promise<BoxJson> {
  const res = await createBox(await baseBody(extra));
  if (res.status !== 201)
    throw new Error(`box create ${res.status} ${JSON.stringify(await res.json())}`);
  return (await res.json()) as BoxJson;
}
const getBox = async (id: string) =>
  (await (await send(R().giftBoxGet, 'GET', { cookie: c.reader.cookie, id })).json()) as BoxJson;
const patchBox = (
  b: { id: string; version: number },
  body: unknown,
  ifMatch: number | null = b.version,
) =>
  send(R().giftBoxPatch, 'PATCH', {
    cookie: c.writer.cookie,
    id: b.id,
    body,
    ...(ifMatch === null ? {} : { ifMatch }),
  });
const transition = (
  b: { id: string; version: number },
  action: 'Publish' | 'Unpublish' | 'Archive',
  cookie = c.publisher.cookie,
  ifMatch: number = b.version,
) =>
  send(R()[`giftBox${action}` as 'giftBoxPublish'], 'POST', {
    cookie,
    id: b.id,
    body: {},
    ifMatch,
  });

const codes = async (res: Response, status = 422, type = 'validation') =>
  (await expectProblem(res, status, type)).errors?.map((e) => e.code).sort();

describe('create and read', () => {
  it('creates a draft box with variant, composition and computed availability', async () => {
    const a = await makeComponent(10);
    const b = await makeComponent(4);
    const res = await createBox(
      await baseBody({
        compareAtMinor: 6000,
        components: [
          { variantId: a.variantId, quantity: 3 },
          { variantId: b.variantId, quantity: 1 },
        ],
      }),
    );
    expect(res.status).toBe(201);
    const box = (await res.json()) as BoxJson;
    expect(res.headers.get('etag')).toBe(`"${box.version}"`);
    expect(res.headers.get('location')).toBe(`${BASE}/${box.id}`);
    expect(box).toMatchObject({ kind: 'gift_box', status: 'draft', soldSeparately: true });
    expect(box.variants).toHaveLength(1);
    expect(box.variants[0]).toMatchObject({
      priceMinor: 4500,
      compareAtMinor: 6000,
      inventory: null,
    });
    expect(box.composition.components.map((x) => x.quantity).sort()).toEqual([1, 3]);
    // packaging stock is 0: nothing can be assembled yet
    expect(box.availableUnits).toBe(0);
    const rows = await auditRows(c, 'gift_box.create', box.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.actorId).toBe(c.writer.id);
  });

  it('availableUnits = min(floor(component available / quantity), packaging available)', async () => {
    const a = await makeComponent(10);
    const b = await makeComponent(9);
    const box = await makeBox({
      components: [
        { variantId: a.variantId, quantity: 3 }, // 3
        { variantId: b.variantId, quantity: 2 }, // 4
      ],
    });
    const itemId = (await makePackagingStock(box.composition.packaging?.id ?? ''))!;
    await adjustStock(c, itemId, 2);
    expect((await getBox(box.id)).availableUnits).toBe(2); // packaging limits
    await adjustStock(c, itemId, 8);
    expect((await getBox(box.id)).availableUnits).toBe(3); // component a limits
  });

  it('has no availability without components, and a draft may be created without any', async () => {
    const box = await makeBox();
    expect(box.composition.components).toEqual([]);
    expect(box.availableUnits).toBeNull();
  });

  it('GET and list only see gift boxes', async () => {
    const box = await makeBox();
    const std = await makePublishable(c);
    const miss = await send(R().giftBoxGet, 'GET', { cookie: c.reader.cookie, id: std.id });
    await expectProblem(miss, 404, 'not-found');
    const list = (await (
      await send(R().giftBoxesList, 'GET', { cookie: c.reader.cookie, query: '?limit=100' })
    ).json()) as { items: { id: string; kind: string; componentCount: number }[] };
    expect(list.items.some((i) => i.id === box.id)).toBe(true);
    expect(list.items.every((i) => i.kind === 'gift_box')).toBe(true);
    expect(list.items.some((i) => i.id === std.id)).toBe(false);
  });
});

async function makePackagingStock(packagingId: string): Promise<string | undefined> {
  const res = await c.env.packaging.packagingGet(
    adminRequest(`/api/v1/admin/packaging/${packagingId}`, {
      method: 'GET',
      cookie: c.reader.cookie,
    }),
    withId(packagingId) as never,
  );
  return ((await res.json()) as { stock: { itemId: string } | null }).stock?.itemId;
}

describe('validation (422)', () => {
  it('rejects an unknown packaging option and an archived one', async () => {
    const res = await createBox(await baseBody({ packagingOptionId: crypto.randomUUID() }));
    expect(await codes(res)).toEqual(['unknown-packaging']);
    const archived = await makePackaging({ status: 'archived' });
    const res2 = await createBox(await baseBody({ packagingOptionId: archived.id }));
    expect(await codes(res2)).toEqual(['packaging-not-active']);
  });

  it('rejects an unknown variant, a draft component and an unpublished component', async () => {
    const unknown = await createBox(
      await baseBody({ components: [{ variantId: crypto.randomUUID(), quantity: 1 }] }),
    );
    expect(await codes(unknown)).toEqual(['unknown-variant']);
    const draft = await makeComponent(5, false);
    const res = await createBox(
      await baseBody({ components: [{ variantId: draft.variantId, quantity: 1 }] }),
    );
    expect(await codes(res)).toEqual(['component-not-published']);
  });

  it('rejects a nested box', async () => {
    const inner = await makeBox();
    const innerVariant = inner.variants[0]?.id ?? '';
    const res = await createBox(
      await baseBody({ components: [{ variantId: innerVariant, quantity: 1 }] }),
    );
    expect(await codes(res)).toEqual(['nested-box']);
    // the generated-column FK is the backstop for a direct write
    const box = await makeBox();
    await expect(
      c.env.handle.db
        .insert(giftBoxComponents)
        .values({ productId: box.id, variantId: innerVariant, quantity: 1 }),
    ).rejects.toThrow();
  });

  it('rejects duplicate components, bad quantities and unknown fields', async () => {
    const a = await makeComponent();
    const dup = await createBox(
      await baseBody({
        components: [
          { variantId: a.variantId, quantity: 1 },
          { variantId: a.variantId, quantity: 2 },
        ],
      }),
    );
    await expectProblem(dup, 422, 'validation');
    for (const quantity of [0, 101, 1.5]) {
      const res = await createBox(
        await baseBody({ components: [{ variantId: a.variantId, quantity }] }),
      );
      await expectProblem(res, 422, 'validation');
    }
    await expectProblem(await createBox(await baseBody({ kind: 'standard' })), 422, 'validation');
    await expectProblem(await createBox(await baseBody({ priceMinor: -1 })), 422, 'validation');
    const noPackaging: Record<string, unknown> = await baseBody();
    delete noPackaging.packagingOptionId;
    await expectProblem(await createBox(noPackaging), 422, 'validation');
  });

  it('a failed create leaves nothing behind', async () => {
    const before = await c.env.handle.db.select({ id: products.id }).from(products);
    await createBox(
      await baseBody({ components: [{ variantId: crypto.randomUUID(), quantity: 1 }] }),
    );
    await createBox(await baseBody({ sku: 'x' }));
    expect(await c.env.handle.db.select({ id: products.id }).from(products)).toHaveLength(
      before.length,
    );
  });

  it('answers 409 for a taken SKU', async () => {
    const box = await makeBox();
    const res = await createBox(await baseBody({ sku: box.variants[0]?.sku }));
    expect(await codes(res, 409, 'conflict')).toEqual(['sku-taken']);
  });
});

describe('patch', () => {
  it('replaces components, packaging and price, and bumps the version', async () => {
    const a = await makeComponent();
    const b = await makeComponent();
    const box = await makeBox({ components: [{ variantId: a.variantId, quantity: 2 }] });
    const other = await makePackaging();
    const res = await patchBox(box, {
      priceMinor: 5200,
      packagingOptionId: other.id,
      components: [
        { variantId: a.variantId, quantity: 5 },
        { variantId: b.variantId, quantity: 1 },
      ],
    });
    expect(res.status).toBe(200);
    const next = (await res.json()) as BoxJson;
    expect(next.version).toBeGreaterThan(box.version);
    expect(res.headers.get('etag')).toBe(`"${next.version}"`);
    expect(next.variants[0]?.priceMinor).toBe(5200);
    expect(next.composition.packaging?.id).toBe(other.id);
    expect(next.composition.components.map((x) => [x.variantId, x.quantity]).sort()).toEqual(
      [
        [a.variantId, 5],
        [b.variantId, 1],
      ].sort(),
    );
    const only = await patchBox(next, { components: [{ variantId: b.variantId, quantity: 1 }] });
    expect(((await only.json()) as BoxJson).composition.components).toHaveLength(1);
    const audit = await auditRows(c, 'gift_box.update', box.id);
    expect(audit).toHaveLength(2);
    expect(audit[1]?.before).toBeTruthy();
  });

  it('edits translations and categories through the shared product update', async () => {
    const box = await makeBox();
    const res = await patchBox(box, {
      translations: { az: { name: 'Yeni ad' }, en: { name: 'New name' } },
      featured: true,
    });
    expect(res.status).toBe(200);
    const next = (await res.json()) as BoxJson;
    expect(next.translations.az?.name).toBe('Yeni ad');
    expect(next.translations.en?.name).toBe('New name');
    expect(next.featured).toBe(true);
  });

  it('requires If-Match and answers 412 on a stale version', async () => {
    const box = await makeBox();
    await expectProblem(await patchBox(box, { priceMinor: 1 }, null), 422, 'validation');
    expect((await patchBox(box, { priceMinor: 1000 })).status).toBe(200);
    await expectProblem(await patchBox(box, { priceMinor: 2000 }), 412, 'version-mismatch');
    expect((await getBox(box.id)).variants[0]?.priceMinor).toBe(1000);
  });

  it('is atomic: a bad component rolls back the price change', async () => {
    const box = await makeBox();
    const res = await patchBox(box, {
      priceMinor: 9999,
      components: [{ variantId: crypto.randomUUID(), quantity: 1 }],
    });
    expect(await codes(res)).toEqual(['unknown-variant']);
    const after = await getBox(box.id);
    expect(after.variants[0]?.priceMinor).toBe(4500);
    expect(after.version).toBe(box.version);
  });

  it('rejects an empty patch and unknown fields, and answers 404 for a standard product id', async () => {
    const box = await makeBox();
    await expectProblem(await patchBox(box, {}), 422, 'validation');
    await expectProblem(await patchBox(box, { boxEligible: true }), 422, 'validation');
    const std = await makePublishable(c);
    await expectProblem(await patchBox(std, { priceMinor: 1 }), 404, 'not-found');
  });
});

describe('publish, lifecycle and delete', () => {
  async function publishableBox(stock = 5) {
    const a = await makeComponent(stock);
    return makeBox({ components: [{ variantId: a.variantId, quantity: 1 }] });
  }

  it('lists every unmet box requirement and leaves the box a draft', async () => {
    const draftPackaging = await makePackaging({ status: 'draft' });
    const box = await makeBox({ packagingOptionId: draftPackaging.id });
    expect(await codes(await transition(box, 'Publish'))).toEqual([
      'components-required',
      'packaging-not-active',
    ]);
    expect((await getBox(box.id)).status).toBe('draft');
    expect(await auditRows(c, 'product.publish', box.id)).toHaveLength(0);
  });

  it('reports the shared product requirements too (image, primary category)', async () => {
    const a = await makeComponent();
    const packaging = await makePackaging();
    const res = await createBox({
      sku: sku(),
      priceMinor: 100,
      packagingOptionId: packaging.id,
      translations: { az: { name: uniq('Bare ') } },
      components: [{ variantId: a.variantId, quantity: 1 }],
    });
    const box = (await res.json()) as BoxJson;
    expect(await codes(await transition(box, 'Publish'))).toEqual([
      'image-with-alt-required',
      'primary-category-required',
    ]);
  });

  it('publishes, then guards the published box', async () => {
    const box = await publishableBox();
    const pub = await transition(box, 'Publish');
    expect(pub.status).toBe(200);
    const published = (await pub.json()) as BoxJson;
    expect(published.status).toBe('published');
    expect(published.publishedAt).not.toBeNull();
    expect((await getProduct(c, box.id)).kind).toBe('gift_box');

    // a published box keeps a component and an active packaging option
    expect(await codes(await patchBox(published, { components: [] }))).toEqual([
      'components-required',
    ]);
    const draft = await makePackaging({ status: 'draft' });
    expect(await codes(await patchBox(published, { packagingOptionId: draft.id }))).toEqual([
      'packaging-not-active',
    ]);
    const fresh = await getBox(box.id);
    expect((await patchBox(fresh, { priceMinor: 4000 })).status).toBe(200);
    // an already published box cannot be published again
    await expectProblem(
      await transition(await getBox(box.id), 'Publish'),
      409,
      'invalid-state-transition',
    );
  });

  it('a component that is not published blocks publishing the box', async () => {
    const a = await makeComponent(5);
    const box = await makeBox({ components: [{ variantId: a.variantId, quantity: 1 }] });
    const comp = await getProduct(c, a.productId);
    expect((await lifecycle(c, c.publisher, comp, 'unpublish')).status).toBe(200);
    expect(await codes(await transition(box, 'Publish'))).toEqual(['component-not-published']);
  });

  it('the commit-time guard backstops a direct publish without a composition', async () => {
    const box = await makeBox();
    await c.env.handle.db
      .delete(giftBoxCompositions)
      .where(eq(giftBoxCompositions.productId, box.id));
    const via = await lifecycle(c, c.publisher, await getProduct(c, box.id), 'publish');
    expect(via.status).toBe(409);
    await expectProblem(via, 409, 'invalid-state-transition');
  });

  it('needs catalog.publish for lifecycle and ETag for every mutation', async () => {
    const box = await publishableBox();
    await expectProblem(await transition(box, 'Publish', c.writer.cookie), 403, 'forbidden');
    await expectProblem(
      await transition(box, 'Publish', c.publisher.cookie, box.version + 5),
      412,
      'version-mismatch',
    );
    expect((await transition(box, 'Publish')).status).toBe(200);
    const live = await getBox(box.id);
    const un = await transition(live, 'Unpublish');
    expect(un.status).toBe(200);
    expect(((await un.json()) as BoxJson).status).toBe('draft');
  });

  it('archives a published box and refuses to delete anything but a draft', async () => {
    const box = await publishableBox();
    await transition(box, 'Publish');
    const live = await getBox(box.id);
    const del = await send(R().giftBoxDelete, 'DELETE', {
      cookie: c.writer.cookie,
      id: box.id,
      ifMatch: live.version,
    });
    await expectProblem(del, 409, 'invalid-state-transition');
    const arch = await transition(live, 'Archive');
    expect(arch.status).toBe(200);
    expect(((await arch.json()) as BoxJson).status).toBe('archived');
  });

  it('deletes a draft with its composition and answers 412 / 404', async () => {
    const a = await makeComponent();
    const box = await makeBox({ components: [{ variantId: a.variantId, quantity: 2 }] });
    const del = (ifMatch: number, id = box.id) =>
      send(R().giftBoxDelete, 'DELETE', { cookie: c.writer.cookie, id, ifMatch });
    await expectProblem(await del(box.version + 3), 412, 'version-mismatch');
    expect((await del(box.version)).status).toBe(204);
    expect(
      await c.env.handle.db
        .select()
        .from(giftBoxComponents)
        .where(eq(giftBoxComponents.productId, box.id)),
    ).toEqual([]);
    expect(
      await c.env.handle.db
        .select()
        .from(giftBoxCompositions)
        .where(eq(giftBoxCompositions.productId, box.id)),
    ).toEqual([]);
    await expectProblem(await del(1), 404, 'not-found');
    const std = await makePublishable(c);
    await expectProblem(await del(std.version, std.id), 404, 'not-found');
    expect(await auditRows(c, 'product.delete', box.id)).toHaveLength(1);
    // the component product is untouched
    expect((await getProduct(c, a.productId)).status).toBe('published');
  });
});

describe('access', () => {
  it('rejects anonymous callers and callers without the right permission', async () => {
    const body = await baseBody();
    expect((await createBox(body, '')).status).toBe(401);
    await expectProblem(await createBox(body, c.reader.cookie), 403, 'forbidden');
    const nobody = await send(R().giftBoxesList, 'GET', { cookie: '' });
    expect(nobody.status).toBe(401);
    const box = await makeBox();
    const res = await send(R().giftBoxPatch, 'PATCH', {
      cookie: c.reader.cookie,
      id: box.id,
      body: { priceMinor: 1 },
      ifMatch: box.version,
    });
    expect(res.status).toBe(403);
  });
  it('unsafe methods reject a foreign or missing origin (csrf) on every write route', async () => {
    const box = await makeBox();
    const writes: [string, Handler, string, boolean][] = [
      ['create', R().giftBoxCreate, 'POST', false],
      ['patch', R().giftBoxPatch, 'PATCH', true],
      ['delete', R().giftBoxDelete, 'DELETE', true],
      ['publish', R().giftBoxPublish, 'POST', true],
      ['unpublish', R().giftBoxUnpublish, 'POST', true],
      ['archive', R().giftBoxArchive, 'POST', true],
    ];
    for (const [name, h, method, needsId] of writes) {
      for (const headers of [
        { origin: 'https://evil.example' },
        { origin: '' },
        { 'sec-fetch-site': 'cross-site' },
      ]) {
        const request = adminRequest(`${BASE}${needsId ? `/${box.id}` : ''}`, {
          method: method as 'POST',
          cookie: c.writer.cookie,
          headers: { 'if-match': '"1"', ...headers },
          body: {},
        });
        const res = needsId ? await h(request, withId(box.id) as never) : await h(request);
        expect(res.status, `${name} ${JSON.stringify(headers)}`).toBe(403);
        expect(((await res.json()) as { type: string }).type).toMatch(/csrf/);
      }
    }
    expect((await getBox(box.id)).version).toBe(box.version);
  });
});
