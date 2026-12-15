import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { attributes } from '@/db/schema';
import { signCursor } from '@/server/shared';
import { CURSOR_KEY } from '../../helpers/staff';
import {
  expectProblem,
  getProduct,
  lifecycle,
  patchProduct,
  seedAttribute,
} from '../catalog-products/helpers';
import {
  createPublicEnv,
  getList,
  listOk,
  seedBrand,
  seedCategory,
  seedProduct,
  type ListBody,
  type PublicEnv,
} from './helpers';

let e: PublicEnv;
beforeAll(async () => {
  e = await createPublicEnv();
});
afterAll(async () => {
  await e.close();
});

const names = (b: { items: { name: string }[] }) => b.items.map((i) => i.name);

const brandValues = (body: ListBody) => {
  const f = body.facets?.find((x) => x.kind === 'brand');
  return f && f.kind === 'brand' ? f.values : [];
};
const priceOf = (body: ListBody) => {
  const f = body.facets?.find((x) => x.kind === 'price');
  return f && f.kind === 'price' ? [f.min?.amountMinor, f.max?.amountMinor] : [];
};
const pairs = (body: ListBody) =>
  brandValues(body)
    .map((v) => `${v.value}:${v.count}:${v.selected}`)
    .sort();

describe('filters, sorting and descendants', () => {
  it('category filter includes descendants; brand OR; price inclusive; inStock', async () => {
    const root = await seedCategory(e);
    const child = await seedCategory(e, { parentId: root.id });
    const other = await seedCategory(e);
    const b1 = await seedBrand(e, 'Alfa');
    const b2 = await seedBrand(e, 'Beta');
    await seedProduct(e, {
      name: 'P-root',
      categoryId: root.id,
      priceMinor: 1000,
      brandId: b1.id,
      stock: 3,
    });
    await seedProduct(e, {
      name: 'P-child',
      categoryId: child.id,
      priceMinor: 2000,
      brandId: b2.id,
    });
    await seedProduct(e, { name: 'P-other', categoryId: other.id, priceMinor: 3000 });

    expect(names(await listOk(e, `category=${root.slug}&sort=price`))).toEqual([
      'P-root',
      'P-child',
    ]);
    expect(names(await listOk(e, `category=${child.slug}`))).toEqual(['P-child']);
    expect(
      names(await listOk(e, `category=${root.slug}&brand=${b1.slug}&brand=${b2.slug}&sort=-price`)),
    ).toEqual(['P-child', 'P-root']);
    expect(names(await listOk(e, `category=${root.slug}&priceMin=1000&priceMax=1000`))).toEqual([
      'P-root',
    ]);
    expect(names(await listOk(e, `category=${root.slug}&inStock=true`))).toEqual(['P-root']);
    const one = await listOk(e, `category=${root.slug}&sort=price`);
    expect(one.items[0]).toMatchObject({
      brand: { slug: b1.slug },
      priceFrom: { amountMinor: 1000 },
      inStock: true,
      variantCount: 1,
      contentLocale: 'az',
    });
    expect(one.items[0]?.image?.alt).toBeTruthy();
    expect(one.items[1]?.inStock).toBe(false);
  });

  it('brand order and duplicates normalise to one filter', async () => {
    const a = await listOk(e, 'brand=zz-b&brand=aa-a&brand=aa-a');
    expect(a.appliedFilters.brand).toEqual(['aa-a', 'zz-b']);
  });
});

describe('keyset pagination and the filter-bound cursor', () => {
  let slug: string;
  beforeAll(async () => {
    const cat = await seedCategory(e);
    slug = cat.slug;
    // equal prices force the id tiebreak
    for (let i = 0; i < 5; i++) {
      await seedProduct(e, { name: `K${i}`, categoryId: cat.id, priceMinor: i < 3 ? 500 : 900 });
    }
  });

  for (const sort of ['newest', 'price', '-price', 'position']) {
    it(`walks every item exactly once with sort=${sort}`, async () => {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const q: string = `category=${slug}&sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`;
        const body = await listOk(e, q);
        seen.push(...body.items.map((i) => i.id));
        expect(body.facets !== undefined).toBe(cursor === null);
        expect(body.total !== undefined).toBe(cursor === null);
        cursor = body.nextCursor;
        pages++;
      } while (cursor && pages < 10);
      expect(seen).toHaveLength(5);
      expect(new Set(seen).size).toBe(5);
    });
  }

  it('price sort orders ascending and descending', async () => {
    const asc = (await listOk(e, `category=${slug}&sort=price`)).items.map(
      (i) => i.priceFrom.amountMinor,
    );
    expect(asc).toEqual([500, 500, 500, 900, 900]);
    const desc = (await listOk(e, `category=${slug}&sort=-price`)).items.map(
      (i) => i.priceFrom.amountMinor,
    );
    expect(desc).toEqual([900, 900, 500, 500, 500]);
  });

  it('a cursor used with other filters, sort or locale is 422', async () => {
    const first = await listOk(e, `category=${slug}&limit=2&sort=price`);
    const cursor = first.nextCursor as string;
    expect(cursor).toBeTruthy();
    expect((await getList(e, `category=${slug}&limit=2&sort=price&cursor=${cursor}`)).status).toBe(
      200,
    );
    for (const other of [
      `category=${slug}&limit=2&sort=-price`,
      `category=${slug}&limit=2&sort=price&inStock=true`,
      `category=${slug}&limit=2&sort=price&priceMin=1`,
      `category=${slug}&limit=2&sort=price&locale=en`,
      `limit=2&sort=price`,
    ]) {
      const p = await expectProblem(
        await getList(e, `${other}&cursor=${cursor}`),
        422,
        'validation',
      );
      expect(p.errors?.[0]?.pointer).toBe('/query/cursor');
    }
  });

  it('tampered, truncated and oversized cursors are 422', async () => {
    const first = await listOk(e, `category=${slug}&limit=2&sort=price`);
    const cursor = first.nextCursor as string;
    const [payload, mac] = cursor.split('.') as [string, string];
    const flipped = `${mac.slice(0, -2)}${mac.endsWith('AA') ? 'BB' : 'AA'}`;
    const forgedPayload = Buffer.from(
      JSON.stringify(['0', '00000000-0000-4000-8000-000000000000']),
    ).toString('base64url');
    for (const bad of [
      `${payload}.${flipped}`,
      `${forgedPayload}.${mac}`,
      payload,
      `${payload}.${mac}.x`,
      `${payload}.`,
      `.${mac}`,
      `${'a'.repeat(600)}.${mac}`,
      `${payload}.${mac}!`,
    ]) {
      await expectProblem(
        await getList(e, `category=${slug}&limit=2&sort=price&cursor=${encodeURIComponent(bad)}`),
        422,
        'validation',
      );
    }
  });

  it('a cursor signed for another scope with the same key is not accepted', async () => {
    const forged = signCursor(CURSOR_KEY, 'admin-products', [
      '500',
      '00000000-0000-4000-8000-000000000000',
    ]);
    await expectProblem(
      await getList(e, `category=${slug}&sort=price&cursor=${forged}`),
      422,
      'validation',
    );
  });
});

describe('disjunctive facets', () => {
  it('brand counts ignore the brand filter, price bounds ignore the price filter, both keep the rest', async () => {
    const cat = await seedCategory(e);
    const a = await seedBrand(e, 'Aaa');
    const b = await seedBrand(e, 'Bbb');
    await seedProduct(e, { categoryId: cat.id, priceMinor: 100, brandId: a.id });
    await seedProduct(e, { categoryId: cat.id, priceMinor: 200, brandId: a.id, stock: 1 });
    await seedProduct(e, { categoryId: cat.id, priceMinor: 300, brandId: b.id, stock: 1 });
    await seedProduct(e, { categoryId: cat.id, priceMinor: 900, brandId: b.id });
    await seedProduct(e, { categoryId: cat.id, priceMinor: 400 }); // no brand

    const plain = await listOk(e, `category=${cat.slug}`);
    expect(plain.total).toBe(5);
    expect(pairs(plain)).toEqual([`${a.slug}:2:false`, `${b.slug}:2:false`].sort());
    expect(priceOf(plain)).toEqual([100, 900]);

    const byBrand = await listOk(e, `category=${cat.slug}&brand=${a.slug}`);
    expect(byBrand.total).toBe(2);
    expect(pairs(byBrand)).toEqual([`${a.slug}:2:true`, `${b.slug}:2:false`].sort());
    expect(priceOf(byBrand)).toEqual([100, 200]);

    const byPrice = await listOk(e, `category=${cat.slug}&priceMax=250`);
    expect(pairs(byPrice)).toEqual([`${a.slug}:2:false`]);
    expect(priceOf(byPrice)).toEqual([100, 900]);

    const stock = await listOk(e, `category=${cat.slug}&inStock=true`);
    expect(stock.total).toBe(2);
    expect(pairs(stock)).toEqual([`${a.slug}:1:false`, `${b.slug}:1:false`].sort());
    expect(priceOf(stock)).toEqual([200, 300]);

    const zero = await listOk(e, `category=${cat.slug}&brand=${a.slug}&inStock=true&priceMin=250`);
    expect(zero.items).toEqual([]);
    expect(brandValues(zero).find((v) => v.value === a.slug)).toMatchObject({
      count: 0,
      selected: true,
    });
  });
});

describe('box-eligible and sold_separately rules', () => {
  it('box-only products appear only with boxEligible=true', async () => {
    const cat = await seedCategory(e);
    await seedProduct(e, { name: 'Single', categoryId: cat.id });
    await seedProduct(e, {
      name: 'BoxOnly',
      categoryId: cat.id,
      boxEligible: true,
      soldSeparately: false,
    });
    await seedProduct(e, { name: 'Both', categoryId: cat.id, boxEligible: true });
    expect(names(await listOk(e, `category=${cat.slug}&kind=standard`)).sort()).toEqual([
      'Both',
      'Single',
    ]);
    expect(names(await listOk(e, `category=${cat.slug}&boxEligible=true`)).sort()).toEqual([
      'Both',
      'BoxOnly',
    ]);
  });
});

describe('attr.<code> filters', () => {
  it('filters by option code (OR within, AND across); a non-filterable attribute is 422', async () => {
    const cat = await seedCategory(e);
    const attr = await seedAttribute(e.c, 'single_select', { options: 2 });
    const other = await seedAttribute(e.c, 'single_select', { options: 1 });
    const db = e.c.env.handle.db;
    await db.update(attributes).set({ isFilterable: true }).where(eq(attributes.id, attr.id));
    const [row] = await db
      .select({ code: sql<string>`${attributes.code}::text` })
      .from(attributes)
      .where(eq(attributes.id, attr.id));
    const [otherRow] = await db
      .select({ code: sql<string>`${attributes.code}::text` })
      .from(attributes)
      .where(eq(attributes.id, other.id));
    const code = row?.code ?? '';

    const withOpt = async (name: string, optionId: string | null) => {
      const p = await seedProduct(e, { name, categoryId: cat.id, publish: false });
      if (optionId) {
        const res = await patchProduct(e.c, e.c.writer, p, {
          attributeValues: { [attr.id]: { optionIds: [optionId] } },
        });
        expect(res.status).toBe(200);
      }
      const fresh = await getProduct(e.c, p.id);
      expect((await lifecycle(e.c, e.c.publisher, fresh, 'publish')).status).toBe(200);
    };
    await withOpt('Opt0', attr.optionIds[0] ?? '');
    await withOpt('Opt1', attr.optionIds[1] ?? '');
    await withOpt('NoOpt', null);

    expect(names(await listOk(e, `category=${cat.slug}&attr.${code}=opt0`))).toEqual(['Opt0']);
    expect(
      names(await listOk(e, `category=${cat.slug}&attr.${code}=opt0&attr.${code}=opt1`)).sort(),
    ).toEqual(['Opt0', 'Opt1']);
    expect(names(await listOk(e, `category=${cat.slug}&attr.${code}=nope`))).toEqual([]);
    const p = await expectProblem(
      await getList(e, `attr.${otherRow?.code ?? 'zz'}=opt0`),
      422,
      'validation',
    );
    expect(p.errors?.[0]?.code).toBe('unknown_attribute');
  });
});
