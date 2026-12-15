import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { productCategories, products } from '@/db/schema';
import { adminRequest, refreshStepUp, withId } from '../../helpers/staff';
import {
  auditRows,
  createCatalogEnv,
  expectProblem,
  makeCategory,
  makeProduct,
  patchProduct,
  type CatalogEnv,
  type ProductJson,
} from './helpers';

/**
 * Conditional step-up for products (plan section 1 and slice 5): going from effectively restricted
 * to not restricted needs `catalog.publish` and a fresh TOTP, decided inside the write transaction.
 */
let c: CatalogEnv;
beforeAll(async () => {
  c = await createCatalogEnv();
});
afterAll(async () => {
  await c.env.close();
});

const STALE_MS = 11 * 60_000;

/** Three-way matrix: write only (403), publish without fresh TOTP (401), publish + TOTP (200). */
async function threeWay(product: ProductJson, body: unknown) {
  const snapshot = async () =>
    JSON.stringify([
      await c.env.handle.db.select().from(products).where(eq(products.id, product.id)),
      await c.env.handle.db
        .select()
        .from(productCategories)
        .where(eq(productCategories.productId, product.id)),
    ]);
  const before = await snapshot();
  const audits = (await auditRows(c, 'product.update', product.id)).length;

  c.env.clock.advance(STALE_MS);
  await expectProblem(await patchProduct(c, c.writer, product, body), 403, 'forbidden');
  await expectProblem(
    await patchProduct(c, c.publisher, product, body),
    401,
    'two-factor-required',
  );
  // Both failures rolled back: row and links untouched, no audit row.
  expect(await snapshot()).toBe(before);
  expect(await auditRows(c, 'product.update', product.id)).toHaveLength(audits);

  await refreshStepUp(c.env, c.publisher);
  const ok = await patchProduct(c, c.publisher, product, body);
  expect(ok.status).toBe(200);
  const [row] = await auditRows(c, 'product.update', product.id);
  expect(row?.permission).toBe('catalog.publish');
  return { audit: row, response: (await ok.json()) as ProductJson };
}

const restricted = () => makeCategory(c, { ageRestricted: true }, c.writer);

describe('product leaves effective restriction', () => {
  it('removing its only restricted (secondary) category: 403 / 401 / 200 with before and after', async () => {
    const plain = await makeCategory(c);
    const r = await restricted();
    const p = await makeProduct(c, {
      categoryIds: [plain.id, r.id],
      primaryCategoryId: plain.id,
    });
    expect(p.effective.isRestricted).toBe(true);
    const { audit, response } = await threeWay(p, { categoryIds: [plain.id] });
    expect(response.effective.isRestricted).toBe(false);
    const meta = audit?.metadata as {
      effectiveBefore: { isRestricted: boolean };
      effectiveAfter: { isRestricted: boolean };
    };
    expect(meta.effectiveBefore.isRestricted).toBe(true);
    expect(meta.effectiveAfter.isRestricted).toBe(false);
    expect((audit?.before as { categoryIds: string[] }).categoryIds).toContain(r.id);
    expect((audit?.after as { categoryIds: string[] }).categoryIds).not.toContain(r.id);
  });

  it('swapping its restricted primary for an unrestricted category: 403 / 401 / 200', async () => {
    const plain = await makeCategory(c);
    const r = await restricted();
    const p = await makeProduct(c, { categoryIds: [r.id], primaryCategoryId: r.id });
    const { response } = await threeWay(p, {
      categoryIds: [plain.id],
      primaryCategoryId: plain.id,
    });
    expect(response.primaryCategoryId).toBe(plain.id);
    expect(response.effective.isRestricted).toBe(false);
  });

  it('a restricted ancestor counts: a child category inherits the restriction', async () => {
    const plain = await makeCategory(c);
    const parent = await restricted();
    const child = await makeCategory(c, { parentId: parent.id }, c.writer);
    const p = await makeProduct(c, {
      categoryIds: [plain.id, child.id],
      primaryCategoryId: plain.id,
    });
    expect(p.effective.isRestricted).toBe(true);
    await threeWay(p, { categoryIds: [plain.id] });
  });
});

describe('no step-up when the effective restriction stays or grows', () => {
  it('moving between restricted categories needs write only', async () => {
    const r1 = await restricted();
    const r2 = await restricted();
    const p = await makeProduct(c, { categoryIds: [r1.id], primaryCategoryId: r1.id });
    const res = await patchProduct(c, c.writer, p, {
      categoryIds: [r2.id],
      primaryCategoryId: r2.id,
    });
    expect(res.status).toBe(200);
    const next = (await res.json()) as ProductJson;
    expect(next.effective.isRestricted).toBe(true);
    const [row] = await auditRows(c, 'product.update', p.id);
    expect(row?.permission).toBe('catalog.write');
  });

  it('removing an unrestricted category from a restricted product needs write only', async () => {
    const plain = await makeCategory(c);
    const r = await restricted();
    const p = await makeProduct(c, { categoryIds: [plain.id, r.id], primaryCategoryId: r.id });
    expect((await patchProduct(c, c.writer, p, { categoryIds: [r.id] })).status).toBe(200);
  });

  it('an unrestricted product changes categories with write only', async () => {
    const a = await makeCategory(c);
    const b = await makeCategory(c);
    const p = await makeProduct(c, { categoryIds: [a.id], primaryCategoryId: a.id });
    const res = await patchProduct(c, c.writer, p, {
      categoryIds: [b.id],
      primaryCategoryId: b.id,
    });
    expect(res.status).toBe(200);
    const [row] = await auditRows(c, 'product.update', p.id);
    expect(row?.permission).toBe('catalog.write');
  });

  it('field-only edits of a restricted product need write only', async () => {
    const r = await restricted();
    const p = await makeProduct(c, { categoryIds: [r.id], primaryCategoryId: r.id });
    expect((await patchProduct(c, c.writer, p, { featured: true })).status).toBe(200);
  });
});

describe('effective sales gained on a still-restricted product', () => {
  it('moving to a restricted category with sales on: 403 / 401 / 200', async () => {
    const off = await restricted();
    const on = await restricted();
    // Restricted sales on a category needs publish + fresh TOTP.
    await refreshStepUp(c.env, c.publisher);
    const enabled = await c.env.catalog.categoryPatch(
      adminRequest(`/api/v1/admin/categories/${on.id}`, {
        method: 'PATCH',
        cookie: c.publisher.cookie,
        body: { restrictedSalesEnabled: true },
        headers: { 'if-match': `"${on.version}"` },
      }),
      withId(on.id) as never,
    );
    expect(enabled.status).toBe(200);
    await c.env.handle.db.execute(
      sql`UPDATE store_settings SET value = 'true'::jsonb WHERE key = 'catalog.age_restricted_sales_enabled'`,
    );
    try {
      const p = await makeProduct(c, { categoryIds: [off.id], primaryCategoryId: off.id });
      expect(p.effective).toEqual({ isRestricted: true, salesEnabled: false });
      const { response } = await threeWay(p, {
        categoryIds: [on.id],
        primaryCategoryId: on.id,
      });
      expect(response.effective).toEqual({ isRestricted: true, salesEnabled: true });
    } finally {
      await c.env.handle.db.execute(
        sql`UPDATE store_settings SET value = 'false'::jsonb WHERE key = 'catalog.age_restricted_sales_enabled'`,
      );
    }
  });
});
