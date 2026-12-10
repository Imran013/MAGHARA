import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { categories, productCategories, products, slugRedirects } from '@/db/schema';
import {
  CATS,
  auditRows,
  call,
  createCatalogEnv,
  expectProblem,
  getCategory,
  makeCategory,
  patchCategory,
  uniq,
  type CatalogEnv,
  type CategoryJson,
} from './helpers';

let c: CatalogEnv;
beforeAll(async () => {
  c = await createCatalogEnv();
});
afterAll(async () => {
  await c.env.close();
});

const create = (body: unknown, user = c.writer) =>
  call(c.routes.categoryCreate, 'POST', CATS, { cookie: user.cookie, body });
const del = (cat: { id: string; version: number }, ifMatch: number | null = cat.version) =>
  call(
    c.routes.categoryDelete,
    'DELETE',
    `${CATS}/${cat.id}`,
    { cookie: c.writer.cookie, ...(ifMatch === null ? {} : { ifMatch }) },
    cat.id,
  );
const rowCount = async () => (await c.env.handle.db.select().from(categories)).length;

describe('categories: create and read', () => {
  it('creates with a derived slug, 201 + ETag + Location, one audit row without search columns', async () => {
    const res = await create({
      translations: { az: { name: 'Çay və qəhvə' }, en: { name: 'Tea and coffee' } },
    });
    expect(res.status).toBe(201);
    const cat = (await res.json()) as CategoryJson;
    expect(res.headers.get('etag')).toBe(`"${cat.version}"`);
    expect(res.headers.get('location')).toBe(`${CATS}/${cat.id}`);
    expect(cat.translations.az?.slug).toBe('cay-ve-qehve');
    expect(cat.translations.en?.slug).toBe('tea-and-coffee');
    expect(cat.status).toBe('draft');
    expect(cat.effective).toEqual({ isRestricted: false, salesEnabled: true });
    const audit = await auditRows(c, 'category.create', cat.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.permission).toBe('catalog.write');
    expect(JSON.stringify(audit[0]?.after)).not.toMatch(/search/i);
  });

  it('rejects unknown keys and a missing az translation with 422', async () => {
    await expectProblem(
      await create({ translations: { az: { name: 'X' } }, bogus: 1 }),
      422,
      'validation',
    );
    await expectProblem(await create({ translations: { en: { name: 'X' } } }), 422, 'validation');
  });

  it('GET one returns the ETag; unknown id is 404; list returns all rows without a cursor', async () => {
    const cat = await makeCategory(c);
    const get = (id: string) =>
      call(c.routes.categoryGet, 'GET', `${CATS}/${id}`, { cookie: c.reader.cookie }, id);
    const one = await get(cat.id);
    expect(one.status).toBe(200);
    expect(one.headers.get('etag')).toBe(`"${cat.version}"`);
    await expectProblem(await get(crypto.randomUUID()), 404);
    const list = (await (
      await call(c.routes.categoriesList, 'GET', CATS, { cookie: c.reader.cookie })
    ).json()) as { items: CategoryJson[]; nextCursor: null };
    expect(list.nextCursor).toBeNull();
    expect(list.items.find((i) => i.id === cat.id)?.productCount).toBe(0);
  });
});

describe('categories: slugs', () => {
  it('a taken slug conflicts, also across locales and against a retired slug', async () => {
    const a = await makeCategory(c, {
      translations: { az: { name: uniq('Alpha '), slug: 'slug-alpha' } },
    });
    const dup = await create({ translations: { az: { name: 'Beta', slug: 'slug-alpha' } } });
    const p = await expectProblem(dup, 409, 'conflict');
    expect(p.errors?.[0]).toMatchObject({
      pointer: '/body/translations/az/slug',
      code: 'slug-taken',
    });

    const cross = await create({
      translations: { az: { name: 'Gamma' }, en: { name: 'Gamma en', slug: 'slug-alpha' } },
    });
    expect((await expectProblem(cross, 409, 'conflict')).errors?.[0]?.pointer).toBe(
      '/body/translations/en/slug',
    );

    const renamed = await patchCategory(c, c.writer, a, {
      translations: { az: { slug: 'slug-alpha-2' } },
    });
    expect(renamed.status).toBe(200);
    const retired = await create({ translations: { az: { name: 'Delta', slug: 'slug-alpha' } } });
    expect((await expectProblem(retired, 409, 'conflict')).errors?.[0]?.code).toBe('slug-taken');
  });

  it('a slug change writes a redirect; A to B to A leaves none for A', async () => {
    const cat = await makeCategory(c, { translations: { az: { name: 'Route', slug: 'route-a' } } });
    const redirects = async () =>
      (
        await c.env.handle.db
          .select()
          .from(slugRedirects)
          .where(eq(slugRedirects.categoryId, cat.id))
      ).map((r) => r.oldSlug);
    const toB = await patchCategory(c, c.writer, cat, {
      translations: { az: { slug: 'route-b' } },
    });
    expect(toB.status).toBe(200);
    expect(await redirects()).toEqual(['route-a']);
    const b = (await toB.json()) as CategoryJson;
    const toA = await patchCategory(c, c.writer, b, { translations: { az: { slug: 'route-a' } } });
    expect(toA.status).toBe(200);
    expect(await redirects()).toEqual(['route-b']);
    expect(((await toA.json()) as CategoryJson).translations.az?.slug).toBe('route-a');
  });

  it('en: null removes the translation but keeps the en slug claimed through a redirect', async () => {
    const cat = await makeCategory(c, {
      translations: { az: { name: 'Hold az' }, en: { name: 'Hold en', slug: 'hold-en' } },
    });
    const res = await patchCategory(c, c.writer, cat, { translations: { en: null } });
    expect(res.status).toBe(200);
    expect(((await res.json()) as CategoryJson).translations.en).toBeNull();
    const [redirect] = await c.env.handle.db
      .select()
      .from(slugRedirects)
      .where(and(eq(slugRedirects.categoryId, cat.id), eq(slugRedirects.locale, 'en')));
    expect(redirect?.oldSlug).toBe('hold-en');
    const taken = await create({ translations: { az: { name: 'Other', slug: 'hold-en' } } });
    expect((await expectProblem(taken, 409, 'conflict')).errors?.[0]?.code).toBe('slug-taken');
  });

  it('a new locale needs a name', async () => {
    const cat = await makeCategory(c);
    const res = await patchCategory(c, c.writer, cat, {
      translations: { en: { description: 'x' } },
    });
    const p = await expectProblem(res, 422, 'validation');
    expect(p.errors?.[0]).toMatchObject({
      pointer: '/body/translations/en/name',
      code: 'required',
    });
  });
});

describe('categories: concurrency, audit and rollback', () => {
  it('missing If-Match is 422, a stale version is 412 and nothing is written', async () => {
    const cat = await makeCategory(c);
    const none = await patchCategory(c, c.writer, cat, { status: 'draft' }, null);
    expect((await expectProblem(none, 422, 'validation')).errors?.[0]?.pointer).toBe(
      '/headers/if-match',
    );
    const before = (await auditRows(c, 'category.update', cat.id)).length;
    const fresh = await patchCategory(c, c.writer, cat, {
      translations: { az: { name: 'Fresh' } },
    });
    expect(fresh.status).toBe(200);
    const stale = await patchCategory(c, c.writer, cat, {
      translations: { az: { name: 'Stale' } },
    });
    await expectProblem(stale, 412, 'version-mismatch');
    expect((await getCategory(c, cat.id)).translations.az?.name).toBe('Fresh');
    expect(await auditRows(c, 'category.update', cat.id)).toHaveLength(before + 1);
  });

  it('a failed create writes no category, no translation and no audit row', async () => {
    await makeCategory(c, { translations: { az: { name: 'Owner of x', slug: 'rollback-x' } } });
    const total = await rowCount();
    const audits = (await auditRows(c, 'category.create')).length;
    const bad = await create({ translations: { az: { name: 'Boom', slug: 'rollback-x' } } });
    await expectProblem(bad, 409, 'conflict');
    expect(await rowCount()).toBe(total);
    expect(await auditRows(c, 'category.create')).toHaveLength(audits);
  });

  it('writes before and after in the update audit row', async () => {
    const cat = await makeCategory(c, { translations: { az: { name: 'Before name' } } });
    const res = await patchCategory(c, c.writer, cat, {
      translations: { az: { name: 'After name' } },
    });
    expect(res.status).toBe(200);
    const [row] = await auditRows(c, 'category.update', cat.id);
    expect(JSON.stringify(row?.before)).toContain('Before name');
    expect(JSON.stringify(row?.after)).toContain('After name');
  });
});

describe('categories: status and permissions', () => {
  it('status changes and non-draft creation need catalog.publish', async () => {
    const created = await create({ status: 'published', translations: { az: { name: 'Pub' } } });
    await expectProblem(created, 403, 'forbidden');
    const cat = await makeCategory(c);
    await expectProblem(
      await patchCategory(c, c.writer, cat, { status: 'published' }),
      403,
      'forbidden',
    );
    const ok = await patchCategory(c, c.publisher, cat, { status: 'published' });
    expect(ok.status).toBe(200);
    const [row] = await auditRows(c, 'category.update', cat.id);
    expect(row?.permission).toBe('catalog.publish');
  });

  it('a reader cannot write', async () => {
    await expectProblem(
      await create({ translations: { az: { name: 'No' } } }, c.reader),
      403,
      'forbidden',
    );
  });
});

describe('categories: tree rules', () => {
  it('cycles, depth over 4, self and unknown parents are 422 invalid-parent', async () => {
    const l1 = await makeCategory(c);
    const l2 = await makeCategory(c, { parentId: l1.id });
    const l3 = await makeCategory(c, { parentId: l2.id });
    const l4 = await makeCategory(c, { parentId: l3.id });
    const code = async (res: Response) =>
      (await expectProblem(res, 422, 'validation')).errors?.[0]?.code;
    expect(
      await code(await create({ parentId: l4.id, translations: { az: { name: 'Deep' } } })),
    ).toBe('invalid-parent');
    expect(await code(await patchCategory(c, c.writer, l1, { parentId: l3.id }))).toBe(
      'invalid-parent',
    );
    expect(await code(await patchCategory(c, c.writer, l1, { parentId: l1.id }))).toBe(
      'invalid-parent',
    );
    expect(
      await code(
        await create({ parentId: crypto.randomUUID(), translations: { az: { name: 'Ghost' } } }),
      ),
    ).toBe('invalid-parent');
  });
});

describe('categories: delete', () => {
  it('deletes a leaf (204, audit row) and then it is gone', async () => {
    const cat = await makeCategory(c);
    expect((await del(cat)).status).toBe(204);
    expect(await auditRows(c, 'category.delete', cat.id)).toHaveLength(1);
    await expectProblem(
      await call(
        c.routes.categoryGet,
        'GET',
        `${CATS}/${cat.id}`,
        { cookie: c.reader.cookie },
        cat.id,
      ),
      404,
    );
  });

  it('a category with a child or a product is 409 in-use and stays', async () => {
    const parent = await makeCategory(c);
    await makeCategory(c, { parentId: parent.id });
    expect((await expectProblem(await del(parent), 409, 'conflict')).errors?.[0]?.code).toBe(
      'in-use',
    );

    const used = await makeCategory(c);
    const [product] = await c.env.handle.db
      .insert(products)
      .values({ kind: 'standard' })
      .returning();
    await c.env.handle.db
      .insert(productCategories)
      .values({ productId: product?.id ?? '', categoryId: used.id });
    expect((await expectProblem(await del(used), 409, 'conflict')).errors?.[0]?.code).toBe(
      'in-use',
    );
    expect((await getCategory(c, used.id)).productCount).toBe(1);
    expect(await auditRows(c, 'category.delete', used.id)).toHaveLength(0);
  });

  it('delete needs If-Match and a current version', async () => {
    const cat = await makeCategory(c);
    expect((await del(cat, null)).status).toBe(422);
    expect((await del(cat, cat.version + 1)).status).toBe(412);
  });
});

describe('categories: reorder', () => {
  const order = (body: unknown) =>
    call(c.routes.categoriesOrder, 'PUT', `${CATS}/order`, { cookie: c.writer.cookie, body });

  it('reorders exactly the current siblings; one audit row with the ids in order', async () => {
    const parent = await makeCategory(c);
    const a = await makeCategory(c, { parentId: parent.id });
    const b = await makeCategory(c, { parentId: parent.id });
    const d = await makeCategory(c, { parentId: parent.id });
    const res = await order({
      parentId: parent.id,
      items: [d, a, b].map((x) => ({ id: x.id, version: x.version })),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { items: { id: string; position: number }[] };
    expect(body.items.map((i) => i.id)).toEqual([d.id, a.id, b.id]);
    const rows = await auditRows(c, 'category.reorder', parent.id);
    expect(rows).toHaveLength(1);
    expect((rows[0]?.after as { ids: string[] }).ids).toEqual([d.id, a.id, b.id]);
  });

  it('a missing sibling is 422, a stale version is 412', async () => {
    const parent = await makeCategory(c);
    const a = await makeCategory(c, { parentId: parent.id });
    const b = await makeCategory(c, { parentId: parent.id });
    const missing = await order({ parentId: parent.id, items: [{ id: a.id, version: a.version }] });
    expect((await expectProblem(missing, 422, 'validation')).errors?.[0]?.code).toBe(
      'siblings-mismatch',
    );
    const stale = await order({
      parentId: parent.id,
      items: [
        { id: b.id, version: b.version },
        { id: a.id, version: a.version + 5 },
      ],
    });
    await expectProblem(stale, 412, 'version-mismatch');
  });
});
