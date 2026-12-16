import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSeeds } from '@/db/seed';
import { createPublicDiscoveryRoutes } from '@/server/discovery';
import { createPublicCatalogRoutes } from '@/server/catalog-public';
import { createBoxBuilderRoutes } from '@/lib/box-builder/routes';
import { createPublicBoxRoutes } from '@/lib/storefront-boxes';
import { PRODUCTS } from '../../../scripts/db/demo-data/catalog';
import { DEMO_GIFT_BOXES, DEMO_PACKAGING } from '../../../scripts/db/demo-data/gift-boxes';
import {
  assertDemoSeedAllowed,
  seedDemoCatalog,
  type DemoSeedResult,
} from '../../../scripts/db/demo-data/seed';
import { hostReq, ORIGIN } from '../../helpers/http';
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

  it('adds one active [DEMO] discovery flow with results, idempotently', async () => {
    await runSeeds(env.handle.db, { appEnv: 'test' });
    await runSeeds(env.handle.db, { appEnv: 'test' });
    const pub = createPublicDiscoveryRoutes({ deps: env.deps, cursorKey: CURSOR_KEY });
    const res = await pub.flowGet(hostReq(`${ORIGIN}/api/v1/discovery`));
    const { flow } = (await res.json()) as {
      flow: { steps: { title: string; options: { id: string }[] }[] };
    };
    expect(flow.steps).toHaveLength(4);
    expect(flow.steps.every((s) => s.title.startsWith('[DEMO]'))).toBe(true);
    const answer = async (optionIds: (string | undefined)[]) => {
      const query = optionIds.map((id) => `option=${id}`).join('&');
      const url = `${ORIGIN}/api/v1/discovery/results?relax=false&${query}`;
      const results = await pub.results(hostReq(url));
      expect(results.status).toBe(200);
      return ((await results.json()) as { total: number }).total;
    };
    expect(await answer(flow.steps.map((s) => s.options[0]?.id))).toBeGreaterThanOrEqual(3);

    // Most full combinations need no relaxation.
    let combos: (string | undefined)[][] = [[]];
    for (const s of flow.steps) {
      combos = combos.flatMap((c) => s.options.map((o) => [...c, o.id]));
    }
    const totals: number[] = [];
    for (const c of combos) totals.push(await answer(c));
    expect(totals.filter((n) => n >= 3).length / totals.length).toBeGreaterThanOrEqual(0.7);
  }, 60_000);

  it('fills the gift box list and the builder packaging', async () => {
    expect(first).toMatchObject({
      packagingCreated: DEMO_PACKAGING.length,
      giftBoxesCreated: DEMO_GIFT_BOXES.length,
    });
    expect(second).toMatchObject({ packagingCreated: 0, giftBoxesCreated: 0 });

    const boxes = createPublicBoxRoutes({ deps: env.deps, cursorKey: CURSOR_KEY });
    const listRes = await boxes.boxesList(hostReq(`${ORIGIN}/api/v1/gift-boxes`));
    const list = (await listRes.json()) as { items: { available: boolean }[] };
    expect(list.items).toHaveLength(DEMO_GIFT_BOXES.length);
    expect(list.items.every((b) => b.available)).toBe(true);

    const builder = createBoxBuilderRoutes({ deps: env.deps });
    const res = await builder.packaging(hostReq(`${ORIGIN}/api/v1/box-builder/packaging`));
    const packaging = (await res.json()) as { items: { available: boolean }[] };
    expect(packaging.items).toHaveLength(DEMO_PACKAGING.length);
    expect(packaging.items.every((p) => p.available)).toBe(true);
  });

  it('refuses production', () => {
    expect(() => assertDemoSeedAllowed({ appEnv: 'production' })).toThrow();
    expect(() => assertDemoSeedAllowed({ appEnv: 'development', nodeEnv: 'production' })).toThrow();
    expect(() => assertDemoSeedAllowed({ appEnv: 'development' })).not.toThrow();
  });
});
