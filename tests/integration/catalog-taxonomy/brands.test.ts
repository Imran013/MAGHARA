import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { brands, products } from '@/db/schema';
import {
  BRANDS,
  auditRows,
  call,
  createCatalogEnv,
  expectProblem,
  type CatalogEnv,
} from './helpers';

let c: CatalogEnv;
beforeAll(async () => {
  c = await createCatalogEnv();
});
afterAll(async () => {
  await c.env.close();
});

interface BrandJson {
  id: string;
  name: string;
  slug: string;
  productCount: number;
  version: number;
}

const create = (body: unknown, user = c.writer) =>
  call(c.routes.brandCreate, 'POST', BRANDS, { cookie: user.cookie, body });
const make = async (name: string, slug?: string): Promise<BrandJson> => {
  const res = await create({ name, ...(slug ? { slug } : {}) });
  expect(res.status).toBe(201);
  return (await res.json()) as BrandJson;
};
const patch = (brand: BrandJson, body: unknown, ifMatch: number | null = brand.version) =>
  call(
    c.routes.brandPatch,
    'PATCH',
    `${BRANDS}/${brand.id}`,
    { cookie: c.writer.cookie, body, ...(ifMatch === null ? {} : { ifMatch }) },
    brand.id,
  );
const del = (brand: BrandJson, ifMatch: number | null = brand.version) =>
  call(
    c.routes.brandDelete,
    'DELETE',
    `${BRANDS}/${brand.id}`,
    { cookie: c.writer.cookie, ...(ifMatch === null ? {} : { ifMatch }) },
    brand.id,
  );

describe('brands', () => {
  it('creates (201, ETag, Location, slug from the name) with one audit row', async () => {
    const res = await create({ name: 'Çaykənd' });
    expect(res.status).toBe(201);
    const brand = (await res.json()) as BrandJson;
    expect(brand.slug).toBe('caykend');
    expect(brand.productCount).toBe(0);
    expect(res.headers.get('etag')).toBe(`"${brand.version}"`);
    expect(res.headers.get('location')).toBe(`${BRANDS}/${brand.id}`);
    const audit = await auditRows(c, 'brand.create', brand.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.permission).toBe('catalog.write');
  });

  it('a duplicate name is 409 name-taken, case-insensitively; a duplicate slug is slug-taken', async () => {
    await make('Dup Brand', 'dup-brand');
    const name = await create({ name: 'DUP brand', slug: 'other-slug' });
    const p = await expectProblem(name, 409, 'conflict');
    expect(p.errors?.[0]).toMatchObject({ pointer: '/body/name', code: 'name-taken' });
    const slug = await create({ name: 'Another one', slug: 'dup-brand' });
    expect((await expectProblem(slug, 409, 'conflict')).errors?.[0]).toMatchObject({
      pointer: '/body/slug',
      code: 'slug-taken',
    });
  });

  it('rejects unknown keys and an over-long name with 422', async () => {
    await expectProblem(await create({ name: 'X', extra: true }), 422, 'validation');
    await expectProblem(await create({ name: 'x'.repeat(81) }), 422, 'validation');
  });

  it('GET one has the ETag; the list filters by q and sorts by name', async () => {
    const b = await make('Zeta Filter Brand');
    await make('Alpha Filter Brand');
    const one = await call(
      c.routes.brandGet,
      'GET',
      `${BRANDS}/${b.id}`,
      { cookie: c.reader.cookie },
      b.id,
    );
    expect(one.headers.get('etag')).toBe(`"${b.version}"`);
    const list = (await (
      await call(c.routes.brandsList, 'GET', BRANDS, {
        cookie: c.reader.cookie,
        query: '?q=filter%20brand',
      })
    ).json()) as { items: BrandJson[]; nextCursor: null };
    expect(list.nextCursor).toBeNull();
    expect(list.items.map((i) => i.name)).toEqual(['Alpha Filter Brand', 'Zeta Filter Brand']);
  });

  it('updates with If-Match; a stale or missing If-Match changes nothing', async () => {
    const b = await make('Patch Me');
    const ok = await patch(b, { name: 'Patched' });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as BrandJson).name).toBe('Patched');
    await expectProblem(await patch(b, { name: 'Stale' }), 412, 'version-mismatch');
    const none = await patch(b, { name: 'No header' }, null);
    expect((await expectProblem(none, 422, 'validation')).errors?.[0]?.pointer).toBe(
      '/headers/if-match',
    );
    const rows = await auditRows(c, 'brand.update', b.id);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0]?.before)).toContain('Patch Me');
  });

  it('a name collision on update is 409 name-taken and writes no audit row', async () => {
    await make('Taken Name');
    const b = await make('Free Name');
    await expectProblem(await patch(b, { name: 'taken name' }), 409, 'conflict');
    expect(await auditRows(c, 'brand.update', b.id)).toHaveLength(0);
  });

  it('deletes an unused brand; a referenced brand is 409 in-use', async () => {
    const free = await make('Delete Me');
    expect((await del(free)).status).toBe(204);
    expect(await auditRows(c, 'brand.delete', free.id)).toHaveLength(1);

    const used = await make('In Use Brand');
    await c.env.handle.db.insert(products).values({ kind: 'standard', brandId: used.id });
    const res = await del(used);
    expect((await expectProblem(res, 409, 'conflict')).errors?.[0]?.code).toBe('in-use');
    expect(await auditRows(c, 'brand.delete', used.id)).toHaveLength(0);
    const one = await call(
      c.routes.brandGet,
      'GET',
      `${BRANDS}/${used.id}`,
      { cookie: c.reader.cookie },
      used.id,
    );
    expect(((await one.json()) as BrandJson).productCount).toBe(1);
    expect((await c.env.handle.db.select().from(brands)).some((b) => b.id === used.id)).toBe(true);
  });

  it('delete needs If-Match; a reader cannot write', async () => {
    const b = await make('Header Brand');
    expect((await del(b, null)).status).toBe(422);
    expect((await del(b, b.version + 1)).status).toBe(412);
    await expectProblem(await create({ name: 'Nope' }, c.reader), 403, 'forbidden');
  });
});
