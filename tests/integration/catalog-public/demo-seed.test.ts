import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPublicCatalogRoutes } from '@/server/catalog-public';
import { PRODUCTS } from '../../../scripts/db/demo-data/catalog';
import {
  assertDemoSeedAllowed,
  seedDemoCatalog,
  type DemoSeedResult,
} from '../../../scripts/db/demo-data/seed';
import { CURSOR_KEY, createStaffEnv, type StaffEnv } from '../../helpers/staff';
import { createMigratedDb } from '../db/helpers';
import { getDetail, getList, listOk, type PublicEnv } from './helpers';

let env: StaffEnv;
let mediaRoot: string;
let first: DemoSeedResult;
let second: DemoSeedResult;
let e: PublicEnv;

beforeAll(async () => {
  env = await createStaffEnv('2026-12-09T09:00:00Z', await createMigratedDb());
  mediaRoot = await mkdtemp(join(tmpdir(), 'mg-demo-media-'));
  first = await seedDemoCatalog(env.handle.db, { mediaRoot });
  second = await seedDemoCatalog(env.handle.db, { mediaRoot });
  const routes = createPublicCatalogRoutes({ deps: env.deps, cursorKey: CURSOR_KEY });
  e = { routes, close: () => env.close(), c: { env } as never };
}, 180_000);

afterAll(async () => {
  await env.close();
  await rm(mediaRoot, { recursive: true, force: true });
});

const counts = async () =>
  (
    (await env.handle.db.execute(
      sql`SELECT (SELECT count(*) FROM products)::int AS p, (SELECT count(*) FROM product_variants)::int AS v, (SELECT count(*) FROM media_assets)::int AS m`,
    )) as unknown as { rows: unknown[] }
  ).rows;

describe('demo seed', () => {
  it('creates the catalog once and a re-run changes nothing', async () => {
    expect(first.productsCreated).toBe(PRODUCTS.length);
    expect(second).toMatchObject({
      categories: 0,
      brands: 0,
      productsCreated: 0,
      productsExisting: PRODUCTS.length,
    });
    const rows = await counts();
    const again = await seedDemoCatalog(env.handle.db, { mediaRoot });
    expect(again.productsCreated).toBe(0);
    expect(await counts()).toEqual(rows);
  });

  it('lists more than 24 distinct products with images and facets', async () => {
    const body = await listOk(e, 'limit=48');
    expect(body.items.length).toBeGreaterThan(24);
    const slugs = body.items.map((i) => i.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(body.items.some((i) => i.image !== null)).toBe(true);
    expect(body.items.some((i) => !i.inStock)).toBe(true);
    expect(body.items.some((i) => i.variantCount > 1)).toBe(true);
    const brand = body.facets?.find((f) => f.kind === 'brand');
    expect(brand && brand.kind === 'brand' ? brand.values.length : 0).toBeGreaterThan(0);
  });

  it('serves a detail page for a multi-variant product', async () => {
    const res = await getDetail(e, 'klassik-qol-saati-meridian');
    expect(res.status).toBe(200);
    const detail = (await res.json()) as { variants: unknown[] };
    expect(detail.variants.length).toBeGreaterThan(1);
    expect((await getList(e)).status).toBe(200);
  });

  it('refuses production', () => {
    expect(() => assertDemoSeedAllowed({ appEnv: 'production' })).toThrow();
    expect(() => assertDemoSeedAllowed({ appEnv: 'development', nodeEnv: 'production' })).toThrow();
    expect(() => assertDemoSeedAllowed({ appEnv: 'development' })).not.toThrow();
  });
});
