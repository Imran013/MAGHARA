import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectProblem, getProduct, patchProduct } from '../catalog-products/helpers';
import {
  createPublicEnv,
  enableCategorySales,
  getCategories,
  getDetail,
  getList,
  listOk,
  restrictCategory,
  seedCategory,
  seedProduct,
  setGlobalSwitch,
  setProductStatus,
  type PublicEnv,
  type ProductJson,
} from './helpers';

let e: PublicEnv;
beforeAll(async () => {
  e = await createPublicEnv();
});
afterAll(async () => {
  await e.close();
});

const azSlug = (p: ProductJson) => p.translations.az?.slug ?? '';
const enSlug = (p: ProductJson) => p.translations.en?.slug ?? '';

interface Tree {
  items: { slug: string; name: string; children: Tree['items'] }[];
  breadcrumb?: { slug: string; name: string }[];
}
const treeOf = async (query = ''): Promise<Tree> =>
  (await getCategories(e, query)).json() as Promise<Tree>;
const flat = (t: Tree['items']): string[] => t.flatMap((n) => [n.slug, ...flat(n.children)]);

describe('unpublished, archived and restricted items never leak', () => {
  it('draft, unpublished and archived products are absent from the list and 404 on the page', async () => {
    const cat = await seedCategory(e);
    const draft = await seedProduct(e, { name: 'Draft', categoryId: cat.id, publish: false });
    const unpub = await seedProduct(e, { name: 'Unpub', categoryId: cat.id });
    const arch = await seedProduct(e, { name: 'Arch', categoryId: cat.id });
    const live = await seedProduct(e, { name: 'Live', categoryId: cat.id });
    await setProductStatus(e, unpub.id, 'draft');
    await setProductStatus(e, arch.id, 'archived');

    const body = await listOk(e, `category=${cat.slug}`);
    expect(body.items.map((i) => i.name)).toEqual(['Live']);
    expect(body.total).toBe(1);
    for (const p of [draft, unpub, arch]) {
      await expectProblem(
        await getDetail(e, azSlug(await getProduct(e.c, p.id))),
        404,
        'not-found',
      );
    }
    expect((await getDetail(e, azSlug(live))).status).toBe(200);
  });

  it('a draft category is not listed, not a filter target and hides nothing else', async () => {
    const draftCat = await seedCategory(e, { status: 'draft' });
    const kid = await seedCategory(e, { parentId: draftCat.id });
    expect(flat((await treeOf()).items)).not.toContain(draftCat.slug);
    // a published child of a draft parent is unreachable
    expect(flat((await treeOf()).items)).not.toContain(kid.slug);
    await expectProblem(await getList(e, `category=${draftCat.slug}`), 404, 'not-found');
    await expectProblem(await getList(e, `category=${kid.slug}`), 404, 'not-found');
  });

  it('restricted categories and their products stay hidden until category and global switch are on', async () => {
    const cat = await seedCategory(e);
    const sub = await seedCategory(e, { parentId: cat.id });
    const p = await seedProduct(e, { name: 'Cigar', categoryId: sub.id });
    const open = await seedCategory(e);
    await seedProduct(e, { name: 'Safe', categoryId: open.id });
    await restrictCategory(e, cat.id);

    // sales off: category tree, listing, facets, builder and detail all hide it (fail closed)
    expect(flat((await treeOf()).items)).not.toContain(cat.slug);
    expect(flat((await treeOf()).items)).not.toContain(sub.slug);
    await expectProblem(await getList(e, `category=${cat.slug}`), 404, 'not-found');
    await expectProblem(await getDetail(e, azSlug(p)), 404, 'not-found');
    const all = await listOk(e);
    expect(all.items.map((i) => i.name)).not.toContain('Cigar');
    expect(all.items.map((i) => i.name)).toContain('Safe');

    // category flag on but global switch off: still hidden
    await enableCategorySales(e, cat.id);
    expect((await getDetail(e, azSlug(p))).status).toBe(404);
    try {
      await setGlobalSwitch(e, true);
      expect((await getDetail(e, azSlug(p))).status).toBe(200);
      const shown = await listOk(e, `category=${cat.slug}`);
      expect(shown.items.map((i) => [i.name, i.ageRestricted])).toEqual([['Cigar', true]]);
      expect(flat((await treeOf()).items)).toContain(sub.slug);
    } finally {
      await setGlobalSwitch(e, false);
    }
    expect((await getDetail(e, azSlug(p))).status).toBe(404);
  });

  it('a product in a restricted secondary category is hidden too', async () => {
    const plain = await seedCategory(e);
    const restricted = await seedCategory(e);
    const p = await seedProduct(e, { name: 'Dual', categoryId: plain.id });
    const fresh = await getProduct(e.c, p.id);
    const res = await patchProduct(e.c, e.c.publisher, fresh, {
      categoryIds: [plain.id, restricted.id],
    });
    expect(res.status).toBe(200);
    await restrictCategory(e, restricted.id);
    await expectProblem(await getDetail(e, azSlug(p)), 404, 'not-found');
    expect((await listOk(e, `category=${plain.slug}`)).items).toEqual([]);
  });
});

describe('GET /categories', () => {
  it('returns the published tree ordered by position with a breadcrumb for a given category', async () => {
    const root = await seedCategory(e);
    const mid = await seedCategory(e, { parentId: root.id });
    const leaf = await seedCategory(e, { parentId: mid.id });
    const tree = await treeOf();
    const rootNode = tree.items.find((n) => n.slug === root.slug);
    expect(rootNode?.children[0]?.children[0]?.slug).toBe(leaf.slug);
    const crumb = await treeOf(`category=${leaf.slug}`);
    expect(crumb.breadcrumb?.map((c) => c.slug)).toEqual([root.slug, mid.slug, leaf.slug]);
    await expectProblem(await getCategories(e, 'category=no-such-category'), 404, 'not-found');
  });

  it('boxEligible=true prunes categories without a published box-eligible product', async () => {
    const root = await seedCategory(e);
    const withBox = await seedCategory(e, { parentId: root.id });
    const without = await seedCategory(e, { parentId: root.id });
    const empty = await seedCategory(e);
    await seedProduct(e, { categoryId: withBox.id, boxEligible: true });
    await seedProduct(e, { categoryId: without.id });
    const slugs = flat((await treeOf('boxEligible=true')).items);
    expect(slugs).toContain(root.slug);
    expect(slugs).toContain(withBox.slug);
    expect(slugs).not.toContain(without.slug);
    expect(slugs).not.toContain(empty.slug);
    expect(flat((await treeOf()).items)).toContain(empty.slug);
  });

  it('an unpublished box-eligible product does not keep its category', async () => {
    const cat = await seedCategory(e);
    const p = await seedProduct(e, { categoryId: cat.id, boxEligible: true });
    await setProductStatus(e, p.id, 'draft');
    expect(flat((await treeOf('boxEligible=true')).items)).not.toContain(cat.slug);
  });
});

describe('English fallback and product detail', () => {
  it('en request falls back to az text with contentLocale az; with an en row it uses en', async () => {
    const cat = await seedCategory(e);
    const onlyAz = await seedProduct(e, { name: 'Yalniz az', categoryId: cat.id });
    const both = await seedProduct(e, {
      name: 'Ikisi',
      enName: 'Both locales',
      categoryId: cat.id,
    });

    const en = await listOk(e, `category=${cat.slug}&locale=en&sort=price`);
    const byId = new Map(en.items.map((i) => [i.id, i]));
    expect(byId.get(onlyAz.id)).toMatchObject({ name: 'Yalniz az', contentLocale: 'az' });
    expect(byId.get(both.id)).toMatchObject({ name: 'Both locales', contentLocale: 'en' });
    const az = await listOk(e, `category=${cat.slug}`);
    expect(az.items.find((i) => i.id === both.id)).toMatchObject({
      name: 'Ikisi',
      contentLocale: 'az',
    });

    const detailEn = (await (await getDetail(e, enSlug(both), 'locale=en')).json()) as {
      name: string;
      contentLocale: string;
      alternates: { az: string; en: string | null };
    };
    expect(detailEn).toMatchObject({ name: 'Both locales', contentLocale: 'en' });
    expect(detailEn.alternates.en).toBe(`/en/product/${enSlug(both)}`);
    expect(detailEn.alternates.az).toBe(`/mehsul/${azSlug(both)}`);

    const fallback = (await (await getDetail(e, azSlug(onlyAz), 'locale=en')).json()) as {
      name: string;
      contentLocale: string;
      alternates: { en: string | null };
    };
    expect(fallback).toMatchObject({ name: 'Yalniz az', contentLocale: 'az' });
    expect(fallback.alternates.en).toBeNull();
  });

  it('returns variants with price and availability from inventory, media and breadcrumb', async () => {
    const root = await seedCategory(e);
    const leaf = await seedCategory(e, { parentId: root.id });
    const p = await seedProduct(e, {
      name: 'Detal',
      categoryId: leaf.id,
      priceMinor: 1250,
      stock: 4,
    });
    const res = await getDetail(e, azSlug(p));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      id: string;
      variants: {
        price: { amountMinor: number; currency: string };
        available: number;
        inStock: boolean;
      }[];
      media: { alt: string | null }[];
      breadcrumb: { slug: string }[];
      priceFrom: { amountMinor: number };
      inStock: boolean;
      defaultVariantId: string;
      soldSeparately: boolean;
    };
    expect(body.variants).toHaveLength(1);
    expect(body.variants[0]).toMatchObject({
      price: { amountMinor: 1250, currency: 'AZN' },
      available: 4,
      inStock: true,
    });
    expect(body.media[0]?.alt).toBeTruthy();
    expect(body.breadcrumb.map((b) => b.slug)).toEqual([root.slug, leaf.slug]);
    expect(body).toMatchObject({
      priceFrom: { amountMinor: 1250 },
      inStock: true,
      soldSeparately: true,
    });
    expect(body.defaultVariantId).toBeTruthy();
    // no staff-only fields in the public payload
    expect(JSON.stringify(body)).not.toMatch(/onHand|reserved|version|isDemo|status/);
  });

  it('a slug of another locale or a retired slug answers 301 to the canonical API path; hidden stays 404', async () => {
    const cat = await seedCategory(e);
    const p = await seedProduct(e, {
      name: 'Yonlendir',
      enName: 'Redirect me',
      categoryId: cat.id,
    });
    const other = await getDetail(e, enSlug(p));
    expect(other.status).toBe(301);
    expect(other.headers.get('location')).toBe(`/api/v1/products/${azSlug(p)}`);

    const oldSlug = enSlug(p);
    const newSlug = `${oldSlug}-new`;
    const fresh = await getProduct(e.c, p.id);
    const renamed = await patchProduct(e.c, e.c.publisher, fresh, {
      translations: { en: { slug: newSlug } },
    });
    expect(renamed.status).toBe(200);
    const retired = await getDetail(e, oldSlug, 'locale=en');
    expect(retired.status).toBe(301);
    expect(retired.headers.get('location')).toBe(`/api/v1/products/${newSlug}?locale=en`);
    expect(retired.headers.get('location')?.startsWith('//')).toBe(false);

    await setProductStatus(e, p.id, 'draft');
    await expectProblem(await getDetail(e, oldSlug, 'locale=en'), 404, 'not-found');
    await expectProblem(await getDetail(e, newSlug, 'locale=en'), 404, 'not-found');
    await expectProblem(await getDetail(e, azSlug(p)), 404, 'not-found');
  });

  it('is public: no cookie needed, no CORS headers, request id present', async () => {
    const res = await getDetail(e, 'no-such-product');
    expect(res.headers.get('x-request-id')).toBeTruthy();
    expect([...res.headers.keys()].some((k) => k.startsWith('access-control-'))).toBe(false);
  });
});
