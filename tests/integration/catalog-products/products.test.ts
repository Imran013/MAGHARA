import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, slugRedirects } from '@/db/schema';
import {
  PRODUCTS,
  addVariant,
  adjustStock,
  auditRows,
  callP,
  createCatalogEnv,
  expectProblem,
  getProduct,
  makeCategory,
  makeProduct,
  patchProduct,
  seedAttribute,
  seedGiftBox,
  seedMedia,
  uniq,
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

const list = async (query: string, user = c.reader) => {
  const res = await callP(c.env.products.productsList, 'GET', PRODUCTS, {
    cookie: user.cookie,
    query,
  });
  return {
    res,
    body: (await res.json()) as {
      items: ProductJson[] & { name: string }[];
      nextCursor: string | null;
    },
  };
};

describe('create and read', () => {
  it('creates a draft with translations, categories and media; ETag and Location; one audit row', async () => {
    const cat = await makeCategory(c);
    const media = await seedMedia(c);
    const res = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
      cookie: c.writer.cookie,
      body: {
        translations: { az: { name: 'Çay dəsti' }, en: { name: 'Tea set' } },
        categoryIds: [cat.id],
        primaryCategoryId: cat.id,
        media: [media],
        featured: true,
      },
    });
    expect(res.status).toBe(201);
    const p = (await res.json()) as ProductJson;
    expect(res.headers.get('etag')).toBe(`"${p.version}"`);
    expect(res.headers.get('location')).toBe(`${PRODUCTS}/${p.id}`);
    expect(p).toMatchObject({ kind: 'standard', status: 'draft', featured: true });
    expect(p.translations.az?.slug).toBe('cay-desti');
    expect(p.translations.en?.slug).toBe('tea-set');
    expect(p.media).toEqual([{ mediaId: media, position: 0 }]);
    const rows = await auditRows(c, 'product.create', p.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.permission).toBe('catalog.write');
    expect(JSON.stringify(rows[0]?.after)).not.toMatch(/search/i);
  });

  it('rejects gift_box (422, M4), unknown keys (422) and a primary outside the categories', async () => {
    const body = { translations: { az: { name: uniq('X ') } } };
    const gift = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
      cookie: c.writer.cookie,
      body: { ...body, kind: 'gift_box' },
    });
    const p = await expectProblem(gift, 422, 'validation');
    expect(p.errors?.[0]?.code).toBe('gift-box-unsupported');
    const extra = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
      cookie: c.writer.cookie,
      body: { ...body, status: 'published' },
    });
    await expectProblem(extra, 422, 'validation');
    const cat = await makeCategory(c);
    const other = await makeCategory(c);
    const bad = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
      cookie: c.writer.cookie,
      body: { ...body, categoryIds: [cat.id], primaryCategoryId: other.id },
    });
    expect((await expectProblem(bad, 422, 'validation')).errors?.[0]?.code).toBe(
      'primary-not-in-categories',
    );
    const ghost = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
      cookie: c.writer.cookie,
      body: { ...body, categoryIds: [crypto.randomUUID()] },
    });
    expect((await expectProblem(ghost, 422, 'validation')).errors?.[0]?.code).toBe(
      'unknown-category',
    );
  });

  it('GET returns the aggregate with an ETag; unknown id is 404', async () => {
    const p = await makeProduct(c);
    const res = await callP(c.env.products.productGet, 'GET', `${PRODUCTS}/${p.id}`, {
      cookie: c.reader.cookie,
      params: { id: p.id },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('etag')).toBe(`"${p.version}"`);
    const missing = crypto.randomUUID();
    await expectProblem(
      await callP(c.env.products.productGet, 'GET', `${PRODUCTS}/${missing}`, {
        cookie: c.reader.cookie,
        params: { id: missing },
      }),
      404,
      'not-found',
    );
  });
});

describe('list', () => {
  it('filters by status, kind, brand-less, category, q and missingEn; paginates with a signed cursor', async () => {
    const cat = await makeCategory(c);
    const withEn = await makeProduct(c, {
      translations: { az: { name: 'Listaz Alfa' }, en: { name: 'Listen Alpha' } },
      categoryIds: [cat.id],
    });
    const noEn = await makeProduct(c, {
      translations: { az: { name: 'Listaz Beta' } },
      categoryIds: [cat.id],
    });
    const byCat = await list(`?categoryId=${cat.id}`);
    expect(byCat.res.status).toBe(200);
    expect(byCat.body.items.map((i) => i.id).sort()).toEqual([withEn.id, noEn.id].sort());
    const missing = await list(`?categoryId=${cat.id}&missingEn=true`);
    expect(missing.body.items.map((i) => i.id)).toEqual([noEn.id]);
    const has = await list(`?categoryId=${cat.id}&missingEn=false`);
    expect(has.body.items.map((i) => i.id)).toEqual([withEn.id]);
    const q = await list('?q=alpha');
    expect(q.body.items.map((i) => i.id)).toContain(withEn.id);
    expect((await list('?status=published&categoryId=' + cat.id)).body.items).toHaveLength(0);
    expect((await list('?kind=standard&categoryId=' + cat.id)).body.items).toHaveLength(2);

    const page1 = await list(`?categoryId=${cat.id}&limit=1&sort=name`);
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.items[0]?.id).toBe(withEn.id);
    expect(page1.body.nextCursor).toBeTruthy();
    const page2 = await list(
      `?categoryId=${cat.id}&limit=1&sort=name&cursor=${encodeURIComponent(page1.body.nextCursor ?? '')}`,
    );
    expect(page2.body.items.map((i) => i.id)).toEqual([noEn.id]);
    expect(page2.body.nextCursor).toBeNull();
    // A cursor is bound to its sort and filters.
    const forged = await callP(c.env.products.productsList, 'GET', PRODUCTS, {
      cookie: c.reader.cookie,
      query: `?categoryId=${cat.id}&limit=1&cursor=${encodeURIComponent(page1.body.nextCursor ?? '')}`,
    });
    await expectProblem(forged, 422, 'validation');
  });

  it('SKU search finds the product', async () => {
    const p = await addVariant(c, await makeProduct(c), { sku: 'FIND-ME-77' });
    const res = await list('?q=find-me');
    expect(res.body.items.map((i) => i.id)).toContain(p.id);
  });
});

describe('PATCH', () => {
  it('requires If-Match (422), rejects a stale one (412) and writes nothing', async () => {
    const p = await makeProduct(c);
    const missing = await patchProduct(c, c.writer, p, { featured: true }, null);
    const prob = await expectProblem(missing, 422, 'validation');
    expect(prob.errors?.[0]?.pointer).toBe('/headers/if-match');
    const audits = (await auditRows(c, 'product.update', p.id)).length;
    await expectProblem(
      await patchProduct(c, c.writer, p, { featured: true }, p.version + 5),
      412,
      'version-mismatch',
    );
    expect((await getProduct(c, p.id)).featured).toBe(false);
    expect(await auditRows(c, 'product.update', p.id)).toHaveLength(audits);
  });

  it('rejects unknown keys and an empty patch', async () => {
    const p = await makeProduct(c);
    await expectProblem(await patchProduct(c, c.writer, p, { status: 'published' }), 422);
    await expectProblem(await patchProduct(c, c.writer, p, {}), 422);
  });

  it('updates fields, bumps the version and audits before/after', async () => {
    const p = await makeProduct(c);
    const res = await patchProduct(c, c.writer, p, { featured: true, boxEligible: true });
    expect(res.status).toBe(200);
    const next = (await res.json()) as ProductJson;
    expect(next.version).toBeGreaterThan(p.version);
    expect(res.headers.get('etag')).toBe(`"${next.version}"`);
    const [row] = await auditRows(c, 'product.update', p.id);
    expect((row?.before as { featured: boolean }).featured).toBe(false);
    expect((row?.after as { featured: boolean }).featured).toBe(true);
    expect(row?.permission).toBe('catalog.write');
  });

  it('a side-table-only edit (translation) still bumps the product version', async () => {
    const p = await makeProduct(c);
    const res = await patchProduct(c, c.writer, p, {
      translations: { az: { description: 'Yeni təsvir' } },
    });
    expect(((await res.json()) as ProductJson).version).toBeGreaterThan(p.version);
  });

  it('replaces categories and media as sets and keeps media order', async () => {
    const a = await makeCategory(c);
    const b = await makeCategory(c);
    const m1 = await seedMedia(c);
    const m2 = await seedMedia(c);
    const p = await makeProduct(c, { categoryIds: [a.id], primaryCategoryId: a.id, media: [m1] });
    const res = await patchProduct(c, c.writer, p, {
      categoryIds: [b.id, a.id],
      media: [m2, m1],
    });
    const next = (await res.json()) as ProductJson;
    expect([...next.categoryIds].sort()).toEqual([a.id, b.id].sort());
    expect(next.media).toEqual([
      { mediaId: m2, position: 0 },
      { mediaId: m1, position: 1 },
    ]);
    // Removing the primary category without moving the primary is a 422, nothing written.
    const bad = await patchProduct(c, c.writer, next, { categoryIds: [b.id] });
    expect((await expectProblem(bad, 422, 'validation')).errors?.[0]?.code).toBe(
      'primary-not-in-categories',
    );
    expect((await getProduct(c, p.id)).categoryIds).toHaveLength(2);
  });

  it('adding a restricted category needs write only', async () => {
    const plain = await makeCategory(c);
    const restricted = await makeCategory(c, { ageRestricted: true }, c.writer);
    const p = await makeProduct(c, { categoryIds: [plain.id], primaryCategoryId: plain.id });
    const res = await patchProduct(c, c.writer, p, { categoryIds: [plain.id, restricted.id] });
    expect(res.status).toBe(200);
    expect(((await res.json()) as ProductJson).effective.isRestricted).toBe(true);
  });
});

describe('slugs', () => {
  it('derives the slug, rejects a collision across locales (409 slug-taken)', async () => {
    const name = uniq('Slug sinaq ');
    const first = await makeProduct(c, { translations: { az: { name } } });
    const slug = first.translations.az?.slug ?? '';
    const clash = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
      cookie: c.writer.cookie,
      body: { translations: { az: { name: uniq('Basqa ') }, en: { name: 'Other', slug } } },
    });
    const prob = await expectProblem(clash, 409, 'conflict');
    expect(prob.errors?.[0]).toMatchObject({
      code: 'slug-taken',
      pointer: '/body/translations/en/slug',
    });
  });

  it('a slug change writes a redirect; A -> B -> A leaves none; a retired slug stays claimed', async () => {
    const p = await makeProduct(c, { translations: { az: { name: uniq('Dəyişən ') } } });
    const slugA = p.translations.az?.slug ?? '';
    const slugB = `${slugA}-b`;
    const toB = await patchProduct(c, c.writer, p, { translations: { az: { slug: slugB } } });
    const afterB = (await toB.json()) as ProductJson;
    const redirects = () =>
      c.env.handle.db.select().from(slugRedirects).where(eq(slugRedirects.productId, p.id));
    expect((await redirects()).map((r) => r.oldSlug)).toEqual([slugA]);
    // Another product cannot take the retired slug.
    const other = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
      cookie: c.writer.cookie,
      body: { translations: { az: { name: 'Digər', slug: slugA } } },
    });
    expect((await expectProblem(other, 409, 'conflict')).errors?.[0]?.code).toBe('slug-taken');
    const back = await patchProduct(c, c.writer, afterB, {
      translations: { az: { slug: slugA } },
    });
    expect(back.status).toBe(200);
    expect((await redirects()).map((r) => r.oldSlug)).toEqual([slugB]);
  });

  it('en: null removes the translation but keeps its slug claimed', async () => {
    const p = await makeProduct(c, {
      translations: { az: { name: uniq('Az ') }, en: { name: uniq('En name ') } },
    });
    const enSlug = p.translations.en?.slug ?? '';
    const res = await patchProduct(c, c.writer, p, { translations: { en: null } });
    expect(((await res.json()) as ProductJson).translations.en).toBeNull();
    const clash = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
      cookie: c.writer.cookie,
      body: { translations: { az: { name: uniq('Yeni ') }, en: { name: 'Zed', slug: enSlug } } },
    });
    expect((await expectProblem(clash, 409, 'conflict')).errors?.[0]?.code).toBe('slug-taken');
  });
});

describe('gift box constraints and slug round trips', () => {
  it('boxEligible or not-sold-separately on a gift box is 422, not a 500', async () => {
    const box = await seedGiftBox(c);
    const eligible = await patchProduct(c, c.writer, box, { boxEligible: true });
    expect((await expectProblem(eligible, 422, 'validation')).errors?.[0]?.code).toBe(
      'gift-box-not-box-eligible',
    );
    const separate = await patchProduct(c, c.writer, box, { soldSeparately: false });
    expect((await expectProblem(separate, 422, 'validation')).errors?.[0]?.code).toBe(
      'gift-box-sold-separately',
    );
  });

  it('en delete then recreate with the old slug works and leaves no redirect for it', async () => {
    const p = await makeProduct(c, {
      translations: { az: { name: uniq('Az ') }, en: { name: uniq('En round ') } },
    });
    const enSlug = p.translations.en?.slug ?? '';
    const gone = (await (
      await patchProduct(c, c.writer, p, { translations: { en: null } })
    ).json()) as ProductJson;
    const back = await patchProduct(c, c.writer, gone, {
      translations: { en: { name: 'Back again', slug: enSlug } },
    });
    expect(back.status).toBe(200);
    expect(((await back.json()) as ProductJson).translations.en?.slug).toBe(enSlug);
    const redirects = await c.env.handle.db
      .select()
      .from(slugRedirects)
      .where(eq(slugRedirects.productId, p.id));
    expect(redirects.map((r) => r.oldSlug)).not.toContain(enSlug);
  });
});

describe('attribute values', () => {
  it('stores select, number, boolean and text values (replace per key, null removes)', async () => {
    const sel = await seedAttribute(c, 'multi_select', { options: 3 });
    const num = await seedAttribute(c, 'number');
    const bool = await seedAttribute(c, 'boolean');
    const text = await seedAttribute(c, 'text');
    const p = await makeProduct(c);
    const res = await patchProduct(c, c.writer, p, {
      attributeValues: {
        [sel.id]: { optionIds: sel.optionIds.slice(0, 2) },
        [num.id]: { number: 12.5 },
        [bool.id]: { boolean: true },
        [text.id]: { text: { az: 'Mətn', en: 'Text' } },
      },
    });
    expect(res.status).toBe(200);
    const next = (await res.json()) as ProductJson;
    const by = (id: string) => next.attributeValues.find((v) => v.attributeId === id);
    expect(by(sel.id)?.optionIds).toHaveLength(2);
    expect(by(num.id)?.number).toBe(12.5);
    expect(by(bool.id)?.boolean).toBe(true);
    expect(by(text.id)?.text).toEqual({ az: 'Mətn', en: 'Text' });
    const second = await patchProduct(c, c.writer, next, {
      attributeValues: { [sel.id]: { optionIds: [sel.optionIds[2] ?? ''] }, [num.id]: null },
    });
    const after = (await second.json()) as ProductJson;
    expect(after.attributeValues.find((v) => v.attributeId === sel.id)?.optionIds).toEqual([
      sel.optionIds[2],
    ]);
    expect(after.attributeValues.find((v) => v.attributeId === num.id)).toBeUndefined();
    expect(after.attributeValues.find((v) => v.attributeId === bool.id)?.boolean).toBe(true);
  });

  it('rejects a type mismatch, a foreign option, many options on single-select and an unknown attribute', async () => {
    const single = await seedAttribute(c, 'single_select');
    const other = await seedAttribute(c, 'single_select');
    const num = await seedAttribute(c, 'number');
    const p = await makeProduct(c);
    const code = async (values: unknown) =>
      (await expectProblem(await patchProduct(c, c.writer, p, { attributeValues: values }), 422))
        .errors?.[0]?.code;
    expect(await code({ [num.id]: { optionIds: single.optionIds } })).toBe('type-mismatch');
    expect(await code({ [single.id]: { boolean: true } })).toBe('type-mismatch');
    expect(await code({ [single.id]: { optionIds: [other.optionIds[0]] } })).toBe('invalid-option');
    expect(await code({ [single.id]: { optionIds: single.optionIds } })).toBe('single-option');
    expect(await code({ [crypto.randomUUID()]: { boolean: true } })).toBe('unknown-attribute');
  });

  it('rejects a variant-axis attribute on the product (422 axis-attribute)', async () => {
    const axis = await seedAttribute(c, 'single_select', { axis: true });
    const p = await makeProduct(c);
    const res = await patchProduct(c, c.writer, p, {
      attributeValues: { [axis.id]: { optionIds: [axis.optionIds[0]] } },
    });
    expect((await expectProblem(res, 422, 'validation')).errors?.[0]?.code).toBe('axis-attribute');
  });
});

describe('DELETE', () => {
  const del = (p: { id: string; version: number }, ifMatch: number | null = p.version) =>
    callP(c.env.products.productDelete, 'DELETE', `${PRODUCTS}/${p.id}`, {
      cookie: c.writer.cookie,
      ifMatch,
      params: { id: p.id },
    });

  it('deletes a draft (with an untouched stock row) and audits it', async () => {
    const p = await addVariant(c, await makeProduct(c));
    expect((await del(p)).status).toBe(204);
    expect(await auditRows(c, 'product.delete', p.id)).toHaveLength(1);
    expect(
      (await c.env.handle.db.select().from(auditLog).where(eq(auditLog.entityId, p.id))).length,
    ).toBeGreaterThan(0);
  });

  it('requires a matching version', async () => {
    const p = await makeProduct(c);
    await expectProblem(await del(p, null), 422, 'validation');
    await expectProblem(await del(p, p.version + 3), 412, 'version-mismatch');
  });

  it('a non-draft product answers 409 invalid-state-transition', async () => {
    const cat = await makeCategory(c);
    const p = await makeProduct(c, { categoryIds: [cat.id], primaryCategoryId: cat.id });
    const archived = await callP(
      c.env.products.productArchive,
      'POST',
      `${PRODUCTS}/${p.id}/archive`,
      {
        cookie: c.publisher.cookie,
        ifMatch: p.version,
        params: { id: p.id },
      },
    );
    const a = (await archived.json()) as ProductJson;
    await expectProblem(await del(a), 409, 'invalid-state-transition');
  });

  it('a product whose variant has stock history answers 409 in-use and stays', async () => {
    const p = await addVariant(c, await makeProduct(c));
    const itemId = p.variants[0]?.inventory?.itemId ?? '';
    await adjustStock(c, itemId, 5);
    await adjustStock(c, itemId, -5);
    const res = await del(p);
    expect((await expectProblem(res, 409, 'conflict')).errors?.[0]?.code).toBe('in-use');
    expect((await getProduct(c, p.id)).id).toBe(p.id);
  });
});

describe('audit rollback', () => {
  it('a failed write leaves no audit row', async () => {
    const p = await makeProduct(c);
    const before = (await c.env.handle.db.select().from(auditLog)).length;
    await expectProblem(
      await patchProduct(c, c.writer, p, { categoryIds: [crypto.randomUUID()] }),
      422,
    );
    expect((await c.env.handle.db.select().from(auditLog)).length).toBe(before);
  });
});

describe('access', () => {
  it('a reader cannot create or patch; a writer cannot publish', async () => {
    const p = await makeProduct(c);
    await expectProblem(await patchProduct(c, c.reader, p, { featured: true }), 403, 'forbidden');
    const created = await callP(c.env.products.productCreate, 'POST', PRODUCTS, {
      cookie: c.reader.cookie,
      body: { translations: { az: { name: 'X' } } },
    });
    await expectProblem(created, 403, 'forbidden');
    const pub = await callP(c.env.products.productPublish, 'POST', `${PRODUCTS}/${p.id}/publish`, {
      cookie: c.writer.cookie,
      ifMatch: p.version,
      params: { id: p.id },
    });
    await expectProblem(pub, 403, 'forbidden');
  });
});
