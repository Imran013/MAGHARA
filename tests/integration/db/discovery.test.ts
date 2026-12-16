import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type DbHandle } from '@/db/driver';
import { createMigratedDb, sqlRows, testDatabaseUrl } from './helpers';

/** Migration 0013 (MG-160). Runs on PGlite, and on real PostgreSQL under `npm run test:pg`. */
let h: DbHandle;
const run = Math.random().toString(36).slice(2, 8);
const made = { flows: [] as string[], categories: [] as string[], attributes: [] as string[] };
const MISSING = '00000000-0000-7000-8000-000000000000';

beforeAll(async () => {
  const url = testDatabaseUrl();
  h = url ? await createDb(url, { poolMax: 1 }) : await createMigratedDb();
});
afterAll(async () => {
  const list = (ids: string[]) => ids.map((i) => `'${i}'`).join(',') || `'${MISSING}'`;
  await sqlRows(h, `DELETE FROM discovery_flows WHERE id IN (${list(made.flows)})`);
  await sqlRows(h, `DELETE FROM categories WHERE id IN (${list(made.categories)})`);
  await sqlRows(h, `DELETE FROM attributes WHERE id IN (${list(made.attributes)})`);
  await h.close();
});

async function constraintOf(statement: string): Promise<string | null> {
  try {
    await sqlRows(h, statement);
    return null;
  } catch (error) {
    return (error as { constraint?: string }).constraint ?? 'unknown';
  }
}
const idOf = async (q: string) => String((await sqlRows(h, q))[0]?.id);
async function flow(status = 'draft'): Promise<string> {
  const id = await idOf(
    `INSERT INTO discovery_flows (name, status) VALUES ('f', '${status}') RETURNING id::text AS id`,
  );
  made.flows.push(id);
  return id;
}
const step = (flowId: string, type: string, attribute = 'NULL', selection = 'single') =>
  `INSERT INTO discovery_steps (flow_id, position, type, attribute_id, selection)
   VALUES ('${flowId}', 0, '${type}', ${attribute}, '${selection}') RETURNING id::text AS id`;
const option = (stepId: string, type: string, cols: string, vals: string) =>
  `INSERT INTO discovery_step_options (step_id, step_type, ${cols}) VALUES ('${stepId}', '${type}', ${vals})`;
async function attribute(n: string) {
  const id = await idOf(
    `INSERT INTO attributes (code, type, is_discovery) VALUES ('d_${run}_${n}', 'single_select', true) RETURNING id::text AS id`,
  );
  made.attributes.push(id);
  const optionId = await idOf(
    `INSERT INTO attribute_options (attribute_id, code) VALUES ('${id}', 'a') RETURNING id::text AS id`,
  );
  return { id, optionId };
}

describe('discovery schema', () => {
  it('allows at most one active flow', async () => {
    await sqlRows(h, `UPDATE discovery_flows SET status = 'archived' WHERE status = 'active'`);
    await flow('active');
    await flow('draft');
    expect(
      await constraintOf(`INSERT INTO discovery_flows (name, status) VALUES ('g', 'active')`),
    ).toBe('discovery_flows_one_active_uq');
  });

  it('keeps price-band steps single-select and ties attribute_id to attribute steps', async () => {
    const f = await flow();
    expect(await constraintOf(step(f, 'price_band', 'NULL', 'multi'))).toBe(
      'discovery_steps_price_single_ck',
    );
    expect(await constraintOf(step(f, 'attribute'))).toBe('discovery_steps_attribute_ck');
  });

  it('forces the option target to match the step type and attribute', async () => {
    const f = await flow();
    const a = await attribute('a');
    const b = await attribute('b');
    const cat = await idOf(`INSERT INTO categories DEFAULT VALUES RETURNING id::text AS id`);
    made.categories.push(cat);
    const price = await idOf(step(f, 'price_band'));
    const catStep = await idOf(step(f, 'category_set'));
    const attrStep = await idOf(step(f, 'attribute', `'${a.id}'`));
    const target = 'discovery_step_options_target_ck';
    const attr = (o: string) =>
      option(attrStep, 'attribute', 'step_attribute_id, attribute_option_id', `'${a.id}', '${o}'`);

    expect(await constraintOf(option(price, 'price_band', 'category_id', `'${cat}'`))).toBe(target);
    expect(await constraintOf(option(price, 'price_band', 'min_minor, max_minor', '5, 5'))).toBe(
      target,
    );
    expect(await constraintOf(option(catStep, 'category_set', 'min_minor', '1'))).toBe(target);
    // A step_type that lies about the step is stopped by the composite FK.
    expect(await constraintOf(option(catStep, 'price_band', 'min_minor', '1'))).toBe(
      'discovery_step_options_step_fk',
    );
    expect(await constraintOf(attr(b.optionId))).toBe('discovery_step_options_attribute_option_fk');

    expect(await constraintOf(option(price, 'price_band', 'max_minor', '100'))).toBeNull();
    expect(
      await constraintOf(option(catStep, 'category_set', 'category_id', `'${cat}'`)),
    ).toBeNull();
    expect(await constraintOf(attr(a.optionId))).toBeNull();

    // RESTRICT: referenced targets cannot be deleted; deleting the flow cascades.
    expect(await constraintOf(`DELETE FROM categories WHERE id = '${cat}'`)).toBe(
      'discovery_step_options_category_id_fk',
    );
    expect(await constraintOf(`DELETE FROM attributes WHERE id = '${a.id}'`)).not.toBeNull();
    await sqlRows(h, `DELETE FROM discovery_flows WHERE id = '${f}'`);
    expect(await constraintOf(`DELETE FROM categories WHERE id = '${cat}'`)).toBeNull();
  });
});
