import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addVariant,
  auditRows,
  createCatalogEnv,
  deleteVariant,
  expectProblem,
  getProduct,
  lifecycle,
  makeCategory,
  makeProduct,
  makePublishable,
  patchProduct,
  patchVariant,
  seedMedia,
  type CatalogEnv,
  type ProductJson,
} from './helpers';

let c: CatalogEnv;
beforeAll(async () => {
  c = await createCatalogEnv();
});
afterAll(async () => {
  await c.env.close();
});

const publish = (p: { id: string; version: number }, ifMatch: number | null = p.version) =>
  lifecycle(c, c.publisher, p, 'publish', ifMatch);

const codes = async (res: Response) =>
  (await expectProblem(res, 422, 'validation')).errors?.map((e) => e.code).sort();

describe('publish requirements', () => {
  it('a bare draft lists every missing item', async () => {
    const p = await makeProduct(c);
    expect(await codes(await publish(p))).toEqual([
      'active-variant-required',
      'image-with-alt-required',
      'primary-category-required',
    ]);
    expect((await getProduct(c, p.id)).status).toBe('draft');
    expect(await auditRows(c, 'product.publish', p.id)).toHaveLength(0);
  });

  it('each requirement on its own is reported', async () => {
    const cat = await makeCategory(c);
    const media = await seedMedia(c);
    const noMedia = await addVariant(
      c,
      await makeProduct(c, { categoryIds: [cat.id], primaryCategoryId: cat.id }),
    );
    expect(await codes(await publish(noMedia))).toEqual(['image-with-alt-required']);

    const noAlt = await addVariant(
      c,
      await makeProduct(c, {
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [await seedMedia(c, null)],
      }),
    );
    expect(await codes(await publish(noAlt))).toEqual(['image-with-alt-required']);

    const noVariant = await makeProduct(c, {
      categoryIds: [cat.id],
      primaryCategoryId: cat.id,
      media: [media],
    });
    expect(await codes(await publish(noVariant))).toEqual(['active-variant-required']);

    const inactiveOnly = await addVariant(c, noVariant, { status: 'inactive' });
    expect(await codes(await publish(inactiveOnly))).toEqual(['active-variant-required']);

    const noPrimary = await addVariant(c, await makeProduct(c, { media: [media] }));
    expect(await codes(await publish(noPrimary))).toEqual(['primary-category-required']);
  });
});

describe('transitions', () => {
  it('publish sets publishedAt and the price range, audits with catalog.publish', async () => {
    const draft = await makePublishable(c);
    const withSecond = await addVariant(c, draft, { priceMinor: 2500 });
    const res = await publish(withSecond);
    expect(res.status).toBe(200);
    const p = (await res.json()) as ProductJson;
    expect(p.status).toBe('published');
    expect(p.publishedAt).not.toBeNull();
    expect([p.priceFromMinor, p.priceToMinor]).toEqual([1000, 2500]);
    expect(res.headers.get('etag')).toBe(`"${p.version}"`);
    const [row] = await auditRows(c, 'product.publish', p.id);
    expect(row?.permission).toBe('catalog.publish');
    expect((row?.before as { status: string }).status).toBe('draft');
    expect((row?.after as { status: string }).status).toBe('published');
    await expectProblem(await publish(p), 409, 'invalid-state-transition');
  });

  it('unpublish returns to draft; archive works from any state; archived can be published again', async () => {
    const p = (await (await publish(await makePublishable(c))).json()) as ProductJson;
    const un = await lifecycle(c, c.publisher, p, 'unpublish');
    expect(un.status).toBe(200);
    const draft = (await un.json()) as ProductJson;
    expect(draft).toMatchObject({ status: 'draft', publishedAt: null });
    await expectProblem(
      await lifecycle(c, c.publisher, draft, 'unpublish'),
      409,
      'invalid-state-transition',
    );
    const ar = await lifecycle(c, c.publisher, draft, 'archive');
    const archived = (await ar.json()) as ProductJson;
    expect(archived.status).toBe('archived');
    await expectProblem(
      await lifecycle(c, c.publisher, archived, 'archive'),
      409,
      'invalid-state-transition',
    );
    const back = await publish(archived);
    expect(back.status).toBe(200);
    expect(await auditRows(c, 'product.unpublish', p.id)).toHaveLength(1);
    expect(await auditRows(c, 'product.archive', p.id)).toHaveLength(1);
  });

  it('archiving a draft without a primary category is a 422, not a 500', async () => {
    const p = await makeProduct(c);
    const res = await lifecycle(c, c.publisher, p, 'archive');
    expect((await expectProblem(res, 422, 'validation')).errors?.[0]?.code).toBe(
      'primary-category-required',
    );
  });

  it('needs If-Match (422), a current version (412) and catalog.publish (403)', async () => {
    const p = await makePublishable(c);
    await expectProblem(await publish(p, null), 422, 'validation');
    await expectProblem(await publish(p, p.version + 4), 412, 'version-mismatch');
    await expectProblem(await lifecycle(c, c.writer, p, 'publish'), 403, 'forbidden');
    expect((await getProduct(c, p.id)).status).toBe('draft');
    expect(await auditRows(c, 'product.publish', p.id)).toHaveLength(0);
  });
});

describe('published product guards', () => {
  let published: ProductJson;
  beforeAll(async () => {
    published = (await (await publish(await makePublishable(c))).json()) as ProductJson;
  });

  it('the az slug cannot change; the name can', async () => {
    const slug = await patchProduct(c, c.writer, published, {
      translations: { az: { slug: `${published.translations.az?.slug}-new` } },
    });
    expect((await expectProblem(slug, 422, 'validation')).errors?.[0]?.code).toBe('slug-locked');
    const name = await patchProduct(c, c.writer, published, {
      translations: { az: { name: 'Yeni ad' } },
    });
    expect(name.status).toBe(200);
    published = (await name.json()) as ProductJson;
    expect(published.translations.az?.slug).toBeTruthy();
  });

  it('the last image cannot be removed (409), but it can be swapped', async () => {
    const empty = await patchProduct(c, c.writer, published, { media: [] });
    expect((await expectProblem(empty, 409, 'conflict')).errors?.[0]?.code).toBe('last-image');
    const swap = await patchProduct(c, c.writer, published, { media: [await seedMedia(c)] });
    expect(swap.status).toBe(200);
    published = (await swap.json()) as ProductJson;
    expect(published.media).toHaveLength(1);
  });

  it('the primary category cannot be cleared on a published product', async () => {
    const res = await patchProduct(c, c.writer, published, { primaryCategoryId: null });
    expect((await expectProblem(res, 422, 'validation')).errors?.[0]?.code).toBe(
      'primary-category-required',
    );
  });

  it('the last active variant cannot be deactivated or deleted (409), another can', async () => {
    const only = published.variants[0];
    if (!only) throw new Error('no variant');
    const deactivate = await patchVariant(c, c.writer, only, { status: 'inactive' });
    expect((await expectProblem(deactivate, 409, 'conflict')).errors?.[0]?.code).toBe(
      'last-active-variant',
    );
    await expectProblem(await deleteVariant(c, c.writer, only), 409, 'conflict');
    const two = await addVariant(c, published);
    const extra = two.variants.find((v) => v.id !== only.id);
    if (!extra) throw new Error('no second variant');
    expect((await patchVariant(c, c.writer, only, { status: 'inactive' })).status).toBe(200);
    // `only` is now inactive; `extra` is the last active one.
    await expectProblem(await deleteVariant(c, c.writer, extra), 409, 'conflict');
    expect((await getProduct(c, published.id)).variants).toHaveLength(2);
  });
});
