import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  getCategories,
  getDetail,
  getList,
  listOk,
  createPublicEnv,
  seedCategory,
  seedProduct,
  type PublicEnv,
} from './helpers';
import { expectProblem } from '../catalog-products/helpers';

let e: PublicEnv;
beforeAll(async () => {
  e = await createPublicEnv();
});
afterAll(async () => {
  await e.close();
});

const bad = async (query: string) => expectProblem(await getList(e, query), 422, 'validation');

describe('GET /products validation (ADR-022 section 2.4)', () => {
  it.each([
    ['locale=ru'],
    ['locale=az&locale=en'],
    ['kind=bundle'],
    ['kind=standard&kind=gift_box'],
    ['boxEligible=false'],
    ['boxEligible=true&kind=gift_box'],
    ['category=Bad_Slug'],
    ['category=a&category=b'],
    ['sort=relevance'],
    ['sort=-newest'],
    ['sort=price&sort=-price'],
    ['inStock=1'],
    ['priceMin=-1'],
    ['priceMin=1.5'],
    ['priceMin=1e3'],
    ['priceMin=12345678901234'],
    ['priceMax=1000000000001'],
    ['priceMin=500&priceMax=100'],
    ['priceMin=1&priceMin=2'],
    ['limit=0'],
    ['limit=101'],
    ['limit=abc'],
    ['limit=1000'],
    ['brand=BAD_SLUG'],
    ['cursor=%00'],
    ['cursor=not-a-cursor'],
  ])('rejects %s with 422', async (query) => {
    await bad(query);
  });

  it('accepts the boundary values', async () => {
    for (const q of [
      'priceMin=0&priceMax=1000000000000',
      'limit=1',
      'limit=100',
      'priceMin=5&priceMax=5',
    ]) {
      expect((await getList(e, q)).status).toBe(200);
    }
  });

  it('more than 20 brands is 422 (no silent truncation); exactly 20 is accepted', async () => {
    const mk = (n: number) => Array.from({ length: n }, (_, i) => `brand=b${i}`).join('&');
    await bad(mk(21));
    expect((await getList(e, mk(20))).status).toBe(200);
  });

  it('unknown attr code is 422; malformed attr key and values are 422', async () => {
    const p = await bad('attr.nosuchcode=a');
    expect(p.errors?.[0]?.pointer).toBe('/query/attr.nosuchcode');
    await bad('attr.Bad-Code=a');
    await bad('attr.color=UPPER');
    await bad(`attr.color=${Array.from({ length: 21 }, (_, i) => `v${i}`).join('&attr.color=')}`);
    await bad(Array.from({ length: 11 }, (_, i) => `attr.k${i}=a`).join('&'));
  });

  it('more than 64 parameters and a query over 2 KB are 422 (unknown params still count)', async () => {
    await bad(Array.from({ length: 65 }, (_, i) => `x${i}=1`).join('&'));
    expect(
      (await getList(e, Array.from({ length: 64 }, (_, i) => `x${i}=1`).join('&'))).status,
    ).toBe(200);
    await bad(`q=${'a'.repeat(2100)}`);
  });

  it('unknown parameters are ignored', async () => {
    const body = await listOk(e, 'utm_source=x&foo=bar');
    expect(body.items).toEqual([]);
  });

  it('unknown category slug is 404 not-found', async () => {
    await expectProblem(await getList(e, 'category=no-such-category'), 404, 'not-found');
  });

  it('unknown brand slug matches nothing without an error', async () => {
    const cat = await seedCategory(e);
    await seedProduct(e, { categoryId: cat.id });
    const body = await listOk(e, 'brand=unknown-brand-slug');
    expect(body.items).toEqual([]);
  });
});

describe('GET /categories and /products/{slug} validation', () => {
  it('rejects bad locale, boxEligible and category', async () => {
    await expectProblem(await getCategories(e, 'locale=de'), 422, 'validation');
    await expectProblem(await getCategories(e, 'boxEligible=yes'), 422, 'validation');
    await expectProblem(await getCategories(e, 'category=Bad Slug'), 422, 'validation');
    await expectProblem(await getDetail(e, 'x', 'locale=xx'), 422, 'validation');
  });

  it('a malformed or unknown product slug is 404', async () => {
    await expectProblem(await getDetail(e, 'Bad_Slug'), 404, 'not-found');
    await expectProblem(await getDetail(e, 'no-such-product'), 404, 'not-found');
  });
});
