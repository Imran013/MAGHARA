import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { categories } from '@/db/schema';
import { refreshStepUp } from '../../helpers/staff';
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

/**
 * Conditional step-up matrix (plan section 1 and section 4 slice 1): value-dependent rules call
 * `requirePublishStepUp` inside the write transaction; the throw rolls the change back.
 */
let c: CatalogEnv;
beforeAll(async () => {
  c = await createCatalogEnv();
});
afterAll(async () => {
  await c.env.close();
});

const STALE_MS = 11 * 60_000;
const staleTotp = () => c.env.clock.advance(STALE_MS);

interface Case {
  /** Creates the starting state (always allowed with catalog.write only). */
  setup: () => Promise<CategoryJson>;
  patch: (cat: CategoryJson) => unknown;
  /** Target the PATCH goes to (defaults to the category returned by `setup`). */
  target?: (cat: CategoryJson) => CategoryJson;
}

/** Runs the three-way matrix: write only (403), publish without fresh TOTP (401), publish + TOTP (200). */
async function threeWay(spec: Case) {
  const cat = await spec.setup();
  const target = spec.target ? spec.target(cat) : cat;
  const body = spec.patch(cat);
  const snapshot = async () => {
    const rows = await c.env.handle.db
      .select()
      .from(categories)
      .where(eq(categories.id, target.id));
    return JSON.stringify(rows);
  };
  const before = await snapshot();
  const auditsBefore = (await auditRows(c, 'category.update', target.id)).length;

  staleTotp();
  const denied = await patchCategory(c, c.writer, target, body);
  await expectProblem(denied, 403, 'forbidden');

  const noTotp = await patchCategory(c, c.publisher, target, body);
  await expectProblem(noTotp, 401, 'two-factor-required');

  // Both failures rolled back: row untouched, no audit row.
  expect(await snapshot()).toBe(before);
  expect(await auditRows(c, 'category.update', target.id)).toHaveLength(auditsBefore);

  await refreshStepUp(c.env, c.publisher);
  const ok = await patchCategory(c, c.publisher, target, body);
  expect(ok.status).toBe(200);
  const [row] = await auditRows(c, 'category.update', target.id);
  expect(row?.permission).toBe('catalog.publish');
  return { cat, target, audit: row, response: (await ok.json()) as CategoryJson };
}

const restricted = (extra: Record<string, unknown> = {}) =>
  makeCategory(c, { ageRestricted: true, ...extra }, c.writer);

describe('conditional step-up: losing effective restriction', () => {
  it('clearing ageRestricted: 403 / 401 / 200 with before and after in the audit row', async () => {
    const { audit, response } = await threeWay({
      setup: () => restricted(),
      patch: () => ({ ageRestricted: false }),
    });
    expect(response.ageRestricted).toBe(false);
    expect(response.effective.isRestricted).toBe(false);
    const meta = audit?.metadata as {
      effectiveBefore: { isRestricted: boolean };
      effectiveAfter: { isRestricted: boolean };
    };
    expect(meta.effectiveBefore.isRestricted).toBe(true);
    expect(meta.effectiveAfter.isRestricted).toBe(false);
    expect((audit?.before as { ageRestricted: boolean }).ageRestricted).toBe(true);
    expect((audit?.after as { ageRestricted: boolean }).ageRestricted).toBe(false);
  });

  it('reparenting a child out of a restricted parent: 403 / 401 / 200', async () => {
    let child: CategoryJson | undefined;
    const { response } = await threeWay({
      setup: async () => {
        const parent = await restricted();
        child = await makeCategory(c, { parentId: parent.id }, c.writer);
        expect(child.effective.isRestricted).toBe(true);
        return child;
      },
      patch: () => ({ parentId: null }),
    });
    expect(response.parentId).toBeNull();
    expect(response.effective.isRestricted).toBe(false);
  });

  it('clearing the flag of a parent releases every descendant (subtree rule): 403 / 401 / 200', async () => {
    const { response } = await threeWay({
      setup: async () => {
        const parent = await restricted();
        await makeCategory(c, { parentId: parent.id }, c.writer);
        return parent;
      },
      patch: () => ({ ageRestricted: false }),
    });
    expect(response.effective.isRestricted).toBe(false);
  });

  it('clearing ageRestricted also clears restrictedSalesEnabled in the same update', async () => {
    const cat = await restricted();
    await refreshStepUp(c.env, c.publisher);
    const on = await patchCategory(c, c.publisher, cat, { restrictedSalesEnabled: true });
    expect(on.status).toBe(200);
    const onJson = (await on.json()) as CategoryJson;
    expect(onJson.restrictedSalesEnabled).toBe(true);
    await refreshStepUp(c.env, c.publisher);
    const off = await patchCategory(c, c.publisher, onJson, { ageRestricted: false });
    expect(off.status).toBe(200);
    const after = (await off.json()) as CategoryJson;
    expect(after.ageRestricted).toBe(false);
    expect(after.restrictedSalesEnabled).toBe(false);
  });

  it('clearing the flag of a child whose parent stays restricted needs write only', async () => {
    const parent = await restricted();
    const child = await restricted({ parentId: parent.id });
    const res = await patchCategory(c, c.writer, child, { ageRestricted: false });
    expect(res.status).toBe(200);
    expect(((await res.json()) as CategoryJson).effective.isRestricted).toBe(true);
  });
});

describe('conditional step-up: restricted sales on', () => {
  it('restrictedSalesEnabled on (PATCH): 403 / 401 / 200', async () => {
    const { response } = await threeWay({
      setup: () => restricted(),
      patch: () => ({ restrictedSalesEnabled: true }),
    });
    expect(response.restrictedSalesEnabled).toBe(true);
  });

  it('restrictedSalesEnabled on at creation needs publish and a fresh TOTP', async () => {
    const body = { ageRestricted: true, restrictedSalesEnabled: true };
    const make = (user: typeof c.writer) =>
      call(c.routes.categoryCreate, 'POST', CATS, {
        cookie: user.cookie,
        body: { translations: { az: { name: uniq('Sales on ') } }, ...body },
      });
    staleTotp();
    await expectProblem(await make(c.writer), 403, 'forbidden');
    await expectProblem(await make(c.publisher), 401, 'two-factor-required');
    await refreshStepUp(c.env, c.publisher);
    const ok = await make(c.publisher);
    expect(ok.status).toBe(201);
    const created = (await ok.json()) as CategoryJson;
    const [row] = await auditRows(c, 'category.create', created.id);
    expect(row?.permission).toBe('catalog.publish');
  });

  it('turning it off needs catalog.write only (fast stop)', async () => {
    const cat = await restricted();
    await refreshStepUp(c.env, c.publisher);
    const on = await patchCategory(c, c.publisher, cat, { restrictedSalesEnabled: true });
    const onJson = (await on.json()) as CategoryJson;
    staleTotp();
    const off = await patchCategory(c, c.writer, onJson, { restrictedSalesEnabled: false });
    expect(off.status).toBe(200);
    expect(((await off.json()) as CategoryJson).restrictedSalesEnabled).toBe(false);
    const [row] = await auditRows(c, 'category.update', cat.id);
    expect(row?.permission).toBe('catalog.write');
  });
});

describe('conditional step-up: effective sales gained', () => {
  /** A sales-on node under a sales-off restricted parent, with the global switch on. */
  async function salesOnUnderSalesOff() {
    const parent = await restricted();
    const child = await restricted({ parentId: parent.id });
    await refreshStepUp(c.env, c.publisher);
    const on = await patchCategory(c, c.publisher, child, { restrictedSalesEnabled: true });
    expect(on.status).toBe(200);
    await c.env.handle.db.execute(
      sql`UPDATE store_settings SET value = 'true'::jsonb WHERE key = 'catalog.age_restricted_sales_enabled'`,
    );
    const now = (await on.json()) as CategoryJson;
    expect(now.effective.salesEnabled).toBe(false);
    return { parent, child: now };
  }

  it('reparenting a sales-on node out from under a sales-off ancestor: 403 / 401 / 200', async () => {
    const { response } = await threeWay({
      setup: async () => (await salesOnUnderSalesOff()).child,
      patch: () => ({ parentId: null }),
    });
    expect(response.effective).toEqual({ isRestricted: true, salesEnabled: true });
  });

  it('clearing a sales-off ancestor flag (child gains effective sales): 403 / 401 / 200', async () => {
    const { response } = await threeWay({
      setup: async () => (await salesOnUnderSalesOff()).parent,
      patch: () => ({ ageRestricted: false }),
    });
    expect(response.effective.isRestricted).toBe(false);
  });
});

describe('conditional step-up: no rule fires', () => {
  it('setting ageRestricted: true with write only is 200', async () => {
    const cat = await makeCategory(c, {}, c.writer);
    staleTotp();
    const res = await patchCategory(c, c.writer, cat, { ageRestricted: true });
    expect(res.status).toBe(200);
    const json = (await res.json()) as CategoryJson;
    expect(json.effective.isRestricted).toBe(true);
    const [row] = await auditRows(c, 'category.update', cat.id);
    expect(row?.permission).toBe('catalog.write');
  });

  it('reparenting under a restricted parent (gaining restriction) needs write only', async () => {
    const parent = await restricted();
    const child = await makeCategory(c, {}, c.writer);
    const res = await patchCategory(c, c.writer, child, { parentId: parent.id });
    expect(res.status).toBe(200);
    expect(((await res.json()) as CategoryJson).effective.isRestricted).toBe(true);
  });

  it('restrictedSalesEnabled without ageRestricted is 422', async () => {
    const cat = await makeCategory(c, {}, c.writer);
    const res = await patchCategory(c, c.writer, cat, { restrictedSalesEnabled: true });
    const p = await expectProblem(res, 422, 'validation');
    expect(p.errors?.[0]?.code).toBe('requires-age-restricted');
    expect((await getCategory(c, cat.id)).restrictedSalesEnabled).toBe(false);
  });
});
