import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { adminRequest, createStaffEnv, signedIn, type StaffEnv } from '../../helpers/staff';

/**
 * Concurrent product writes against real PostgreSQL 18 as the runtime role `mg_app`
 * (npm run test:pg sets TEST_APP_DATABASE_URL). Row locks and the unique/registry constraints must
 * settle racing writers into one winner and clean 4xx answers for the others, never a 500.
 */
const url = process.env.TEST_APP_DATABASE_URL;
if (url && !new URL(url).pathname.replace(/^\//, '').endsWith('_test')) {
  throw new Error('TEST_APP_DATABASE_URL must point at a database whose name ends with _test.');
}

const PRODUCTS = '/api/v1/admin/products';

describe.skipIf(!url)('product writes on PostgreSQL 18 as mg_app', () => {
  let handle: DbHandle;
  let env: StaffEnv;
  let owner: Awaited<ReturnType<typeof signedIn>>;
  beforeAll(async () => {
    handle = await createDb(url!, { poolMax: 12 });
    env = await createStaffEnv(undefined, handle);
    owner = await signedIn(env, 'Owner');
  });
  afterAll(async () => {
    await env.close();
  });

  const create = (name: string, slug?: string) =>
    env.products.productCreate(
      adminRequest(PRODUCTS, {
        cookie: owner.cookie,
        body: { translations: { az: { name, ...(slug ? { slug } : {}) } } },
      }),
    );

  const createdProduct = async (): Promise<{ id: string; version: number }> => {
    const res = await create(`PG məhsul ${crypto.randomUUID()}`);
    expect(res.status).toBe(201);
    return (await res.json()) as { id: string; version: number };
  };

  const patch = (p: { id: string; version: number }, body: unknown) =>
    env.products.productPatch(
      adminRequest(`${PRODUCTS}/${p.id}`, {
        method: 'PATCH',
        cookie: owner.cookie,
        body,
        headers: { 'if-match': `"${p.version}"` },
      }),
      { params: Promise.resolve({ id: p.id }) } as never,
    );

  it('two PATCHes with the same If-Match: one 200, one 412', async () => {
    const p = await createdProduct();
    const results = await Promise.all([
      patch(p, { featured: true }),
      patch(p, { boxEligible: true }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 412]);
  });

  it('two variant creates against the same product version: one 201, one 412', async () => {
    const p = await createdProduct();
    const make = (sku: string) =>
      env.products.variantCreate(
        adminRequest(`${PRODUCTS}/${p.id}/variants`, {
          cookie: owner.cookie,
          body: { sku, priceMinor: 100 },
          headers: { 'if-match': `"${p.version}"` },
        }),
        { params: Promise.resolve({ id: p.id }) } as never,
      );
    const results = await Promise.all([
      make(`PG-${crypto.randomUUID().slice(0, 8)}`),
      make(`PG-${crypto.randomUUID().slice(0, 8)}`),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 412]);
  });

  it('racing creates for the same slug: one 201, the rest 409 slug-taken, no 500', async () => {
    const slug = `pg-race-${crypto.randomUUID().slice(0, 8)}`;
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => create(`Yarış ${i}`, slug)),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(5);
  });
});
