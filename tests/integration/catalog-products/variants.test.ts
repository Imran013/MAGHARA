import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inventoryItems, productVariants } from '@/db/schema';
import {
  PRODUCTS,
  addVariant,
  adjustStock,
  auditRows,
  callP,
  createCatalogEnv,
  deleteVariant,
  expectProblem,
  getProduct,
  makeProduct,
  patchVariant,
  seedGiftBox,
  seedAttribute,
  uniqSku,
  type CatalogEnv,
} from './helpers';

let c: CatalogEnv;
beforeAll(async () => {
  c = await createCatalogEnv();
});
afterAll(async () => {
  await c.env.close();
});

const create = (
  p: { id: string; version: number },
  body: unknown,
  ifMatch: number | null = p.version,
) =>
  callP(c.env.products.variantCreate, 'POST', `${PRODUCTS}/${p.id}/variants`, {
    cookie: c.writer.cookie,
    body,
    ifMatch,
    params: { id: p.id },
  });

describe('create', () => {
  it('creates the variant and its stock row, bumps the product, sets the price range, audits once', async () => {
    const p = await makeProduct(c);
    const sku = uniqSku();
    const res = await create(p, { sku, priceMinor: 1500, compareAtMinor: 2000, weightG: 250 });
    expect(res.status).toBe(201);
    const next = (await res.json()) as Awaited<ReturnType<typeof getProduct>>;
    const v = next.variants[0];
    expect(v).toMatchObject({ sku, priceMinor: 1500, compareAtMinor: 2000, status: 'active' });
    expect(v?.inventory).toMatchObject({ onHand: 0, reserved: 0, available: 0 });
    expect(next.version).toBeGreaterThan(p.version);
    expect([next.priceFromMinor, next.priceToMinor]).toEqual([1500, 1500]);
    expect(res.headers.get('location')).toBe(`${PRODUCTS}/${p.id}/variants/${v?.id}`);
    expect(res.headers.get('etag')).toBe(`"${next.version}"`);
    const rows = await auditRows(c, 'variant.create', v?.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.permission).toBe('catalog.write');
  });

  it('SKU collisions (case-insensitive) answer 409 sku-taken and write nothing', async () => {
    const p = await addVariant(c, await makeProduct(c), { sku: 'DUP-SKU-1' });
    const other = await makeProduct(c);
    const audits = (await auditRows(c, 'variant.create')).length;
    const res = await create(other, { sku: 'dup-sku-1', priceMinor: 100 });
    const prob = await expectProblem(res, 409, 'conflict');
    expect(prob.errors?.[0]).toMatchObject({ code: 'sku-taken', pointer: '/body/sku' });
    expect((await getProduct(c, other.id)).variants).toHaveLength(0);
    expect((await getProduct(c, other.id)).version).toBe(other.version);
    expect(await auditRows(c, 'variant.create')).toHaveLength(audits);
    expect(p.variants).toHaveLength(1);
  });

  it('validates price rules, unknown keys and the product If-Match', async () => {
    const p = await makeProduct(c);
    const compare = await create(p, { sku: uniqSku(), priceMinor: 500, compareAtMinor: 500 });
    expect((await expectProblem(compare, 422, 'validation')).errors?.[0]?.code).toBe(
      'compare-at-too-low',
    );
    await expectProblem(await create(p, { sku: uniqSku(), priceMinor: -1 }), 422, 'validation');
    await expectProblem(await create(p, { sku: 'x', priceMinor: 1 }), 422, 'validation');
    await expectProblem(
      await create(p, { sku: uniqSku(), priceMinor: 1, productId: crypto.randomUUID() }),
      422,
      'validation',
    );
    await expectProblem(
      await create(p, { sku: uniqSku(), priceMinor: 1 }, null),
      422,
      'validation',
    );
    await expectProblem(
      await create(p, { sku: uniqSku(), priceMinor: 1 }, p.version + 2),
      412,
      'version-mismatch',
    );
    expect((await getProduct(c, p.id)).variants).toHaveLength(0);
  });

  it('a second variant needs the bumped product version (variant-set change bumps it)', async () => {
    const p = await makeProduct(c);
    const first = await addVariant(c, p);
    await expectProblem(
      await create(p, { sku: uniqSku(), priceMinor: 1 }),
      412,
      'version-mismatch',
    );
    expect((await create(first, { sku: uniqSku(), priceMinor: 1 })).status).toBe(201);
  });

  it('axis values: only axis attributes, only their own options', async () => {
    const axis = await seedAttribute(c, 'single_select', { axis: true });
    const other = await seedAttribute(c, 'single_select', { axis: true });
    const plain = await seedAttribute(c, 'single_select');
    const p = await makeProduct(c);
    const ok = await addVariant(c, p, { axisValues: { [axis.id]: axis.optionIds[0] } });
    expect(ok.variants[0]?.axisValues).toEqual({ [axis.id]: axis.optionIds[0] });
    const notAxis = await create(ok, {
      sku: uniqSku(),
      priceMinor: 1,
      axisValues: { [plain.id]: plain.optionIds[0] },
    });
    expect((await expectProblem(notAxis, 422, 'validation')).errors?.[0]?.code).toBe(
      'not-axis-attribute',
    );
    const foreign = await create(ok, {
      sku: uniqSku(),
      priceMinor: 1,
      axisValues: { [axis.id]: other.optionIds[0] },
    });
    expect((await expectProblem(foreign, 422, 'validation')).errors?.[0]?.code).toBe(
      'invalid-option',
    );
    expect((await getProduct(c, p.id)).variants).toHaveLength(1);
  });
});

describe('gift box', () => {
  it('a second variant is 409 gift-box-single-variant, not a 500', async () => {
    const box = await addVariant(c, await seedGiftBox(c));
    const res = await create(box, { sku: uniqSku(), priceMinor: 100 });
    expect((await expectProblem(res, 409, 'conflict')).errors?.[0]?.code).toBe(
      'gift-box-single-variant',
    );
  });
});

describe('PATCH', () => {
  it('bumps the product version and ETag', async () => {
    const p = await addVariant(c, await makeProduct(c));
    const res = await patchVariant(c, c.writer, p.variants[0]!, { priceMinor: 1234 });
    expect(res.status).toBe(200);
    expect((await getProduct(c, p.id)).version).toBeGreaterThan(p.version);
  });

  it('updates with the variant version, re-derives the price range, audits before/after', async () => {
    const p = await addVariant(c, await makeProduct(c), { priceMinor: 1000 });
    const v = p.variants[0]!;
    const res = await patchVariant(c, c.writer, v, { priceMinor: 1800, weightG: 90 });
    expect(res.status).toBe(200);
    const next = (await res.json()) as typeof v;
    expect(next.priceMinor).toBe(1800);
    expect(next.version).toBeGreaterThan(v.version);
    expect(res.headers.get('etag')).toBe(`"${next.version}"`);
    expect((await getProduct(c, p.id)).priceFromMinor).toBe(1800);
    const [row] = await auditRows(c, 'variant.update', v.id);
    expect((row?.before as { priceMinor: number }).priceMinor).toBe(1000);
    expect((row?.after as { priceMinor: number }).priceMinor).toBe(1800);
  });

  it('missing If-Match is 422, a stale variant version is 412 and writes nothing', async () => {
    const p = await addVariant(c, await makeProduct(c));
    const v = p.variants[0]!;
    await expectProblem(
      await patchVariant(c, c.writer, v, { weightG: 5 }, null),
      422,
      'validation',
    );
    await expectProblem(
      await patchVariant(c, c.writer, v, { weightG: 5 }, v.version + 1),
      412,
      'version-mismatch',
    );
    await expectProblem(await patchVariant(c, c.writer, v, {}), 422, 'validation');
    expect(await auditRows(c, 'variant.update', v.id)).toHaveLength(0);
  });

  it('a price below the existing compare-at price is 422; a duplicate SKU is 409', async () => {
    const p = await addVariant(c, await makeProduct(c), { priceMinor: 1000, compareAtMinor: 1500 });
    const second = await addVariant(c, p, { sku: 'TAKEN-ONE' });
    const v = second.variants.find((x) => x.compareAtMinor !== null)!;
    const low = await patchVariant(c, c.writer, v, { priceMinor: 1600 });
    expect((await expectProblem(low, 422, 'validation')).errors?.[0]?.code).toBe(
      'compare-at-too-low',
    );
    const clash = await patchVariant(c, c.writer, v, { sku: 'taken-one' });
    expect((await expectProblem(clash, 409, 'conflict')).errors?.[0]?.code).toBe('sku-taken');
  });

  it('a variant of another product is 404', async () => {
    const a = await addVariant(c, await makeProduct(c));
    const b = await makeProduct(c);
    const v = a.variants[0]!;
    const res = await callP(
      c.env.products.variantPatch,
      'PATCH',
      `${PRODUCTS}/${b.id}/variants/${v.id}`,
      {
        cookie: c.writer.cookie,
        body: { weightG: 1 },
        ifMatch: v.version,
        params: { id: b.id, variantId: v.id },
      },
    );
    await expectProblem(res, 404, 'not-found');
  });
});

describe('DELETE', () => {
  it('removes a variant and its untouched stock row, bumps the product, audits', async () => {
    const p = await addVariant(c, await makeProduct(c));
    const v = p.variants[0]!;
    const res = await deleteVariant(c, c.writer, v);
    expect(res.status).toBe(204);
    const next = await getProduct(c, p.id);
    expect(next.variants).toHaveLength(0);
    expect(next.version).toBeGreaterThan(p.version);
    expect(
      await c.env.handle.db.select().from(inventoryItems).where(eq(inventoryItems.variantId, v.id)),
    ).toHaveLength(0);
    expect(await auditRows(c, 'variant.delete', v.id)).toHaveLength(1);
  });

  it('stock on hand or ledger history answers 409 in-use and keeps the variant', async () => {
    const p = await addVariant(c, await makeProduct(c));
    const v = p.variants[0]!;
    await adjustStock(c, v.inventory!.itemId, 4);
    const stocked = await expectProblem(await deleteVariant(c, c.writer, v), 409, 'conflict');
    expect(stocked.errors?.[0]?.code).toBe('in-use');
    await adjustStock(c, v.inventory!.itemId, -4);
    const history = await expectProblem(await deleteVariant(c, c.writer, v), 409, 'conflict');
    expect(history.errors?.[0]?.code).toBe('in-use');
    expect(
      await c.env.handle.db.select().from(productVariants).where(eq(productVariants.id, v.id)),
    ).toHaveLength(1);
    expect(await auditRows(c, 'variant.delete', v.id)).toHaveLength(0);
  });

  it('requires If-Match and the current variant version', async () => {
    const p = await addVariant(c, await makeProduct(c));
    const v = p.variants[0]!;
    await expectProblem(await deleteVariant(c, c.writer, v, null), 422, 'validation');
    await expectProblem(
      await deleteVariant(c, c.writer, v, v.version + 1),
      412,
      'version-mismatch',
    );
  });
});
