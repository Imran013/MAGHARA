import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { productAttributeValues, products } from '@/db/schema';
import {
  ATTRS,
  auditRows,
  call,
  createAttrEnv,
  expectProblem,
  getAttr,
  makeAttribute,
  makeOption,
  uniqCode,
  type AttrEnv,
  type AttrJson,
} from './helpers';

let a: AttrEnv;
beforeAll(async () => {
  a = await createAttrEnv();
});
afterAll(async () => {
  await a.env.close();
});

type Ref = { id: string; version: number };
const create = (body: unknown, user = a.writer) =>
  call(a.routes.attributeCreate, 'POST', ATTRS, { cookie: user.cookie, body });
const patch = (attr: Ref, body: unknown, ifMatch: number | null = attr.version) =>
  call(a.routes.attributePatch, 'PATCH', `${ATTRS}/${attr.id}`, {
    cookie: a.writer.cookie,
    body,
    ifMatch,
    params: { id: attr.id },
  });
const del = (attr: Ref, ifMatch: number | null = attr.version) =>
  call(a.routes.attributeDelete, 'DELETE', `${ATTRS}/${attr.id}`, {
    cookie: a.writer.cookie,
    ifMatch,
    params: { id: attr.id },
  });
const tr = (name: string) => ({ az: { name } });

/** Seeds one product value that uses the attribute (and option when given). */
async function useAttribute(attr: AttrJson, optionId?: string) {
  const db = a.env.handle.db;
  const [product] = await db.insert(products).values({ kind: 'standard' }).returning();
  if (!product) throw new Error('no product');
  await db.insert(productAttributeValues).values({
    productId: product.id,
    attributeId: attr.id,
    attributeType: attr.type,
    attributeIsVariantAxis: attr.isVariantAxis,
    ...(optionId ? { optionId } : { valueBoolean: true }),
  });
}

describe('attributes', () => {
  it('creates (201, ETag, Location) with translations and one audit row', async () => {
    const code = uniqCode('create_');
    const res = await create({
      code,
      type: 'number',
      unit: 'kq',
      isFilterable: true,
      translations: { az: { name: 'Çəki' }, en: { name: 'Weight' } },
    });
    expect(res.status).toBe(201);
    const attr = (await res.json()) as AttrJson;
    expect(attr).toMatchObject({ code, type: 'number', unit: 'kq', isFilterable: true });
    expect(attr.translations.en?.name).toBe('Weight');
    expect(res.headers.get('etag')).toBe(`"${attr.version}"`);
    expect(res.headers.get('location')).toBe(`${ATTRS}/${attr.id}`);
    const audit = await auditRows(a, 'attribute.create', attr.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.permission).toBe('catalog.write');
  });

  it.each([
    ['unit on a non-number', { type: 'text', unit: 'kq' }, '/body/unit'],
    ['axis on multi_select', { type: 'multi_select', isVariantAxis: true }, '/body/isVariantAxis'],
    ['filterable text', { type: 'text', isFilterable: true }, '/body/isFilterable'],
    ['discovery text', { type: 'text', isDiscovery: true }, '/body/isDiscovery'],
  ])('rejects %s with 422 before the database', async (_n, extra, pointer) => {
    const res = await create({ code: uniqCode('rule_'), translations: tr('X'), ...extra });
    const p = await expectProblem(res, 422, 'validation');
    expect(p.errors?.[0]?.pointer).toBe(pointer);
  });

  it('rejects unknown keys, a bad code and a missing az name with 422', async () => {
    await expectProblem(
      await create({ code: uniqCode('k_'), type: 'text', translations: tr('X'), extra: 1 }),
      422,
      'validation',
    );
    await expectProblem(
      await create({ code: 'Bad Code', type: 'text', translations: tr('X') }),
      422,
      'validation',
    );
    await expectProblem(
      await create({ code: uniqCode('k_'), type: 'text', translations: { en: { name: 'X' } } }),
      422,
      'validation',
    );
  });

  it('a duplicate code is 409 code-taken and writes no audit row', async () => {
    const first = await makeAttribute(a);
    const before = (await auditRows(a, 'attribute.create')).length;
    const res = await create({ code: first.code, type: 'text', translations: tr('Dup') });
    const p = await expectProblem(res, 409, 'conflict');
    expect(p.errors?.[0]).toMatchObject({ pointer: '/body/code', code: 'code-taken' });
    expect((await auditRows(a, 'attribute.create')).length).toBe(before);
  });

  it('GET one carries the ETag and the options; the list returns everything', async () => {
    const attr = await makeAttribute(a);
    const withOption = await makeOption(a, attr, 'one');
    const one = await call(a.routes.attributeGet, 'GET', `${ATTRS}/${attr.id}`, {
      cookie: a.reader.cookie,
      params: { id: attr.id },
    });
    expect(one.headers.get('etag')).toBe(`"${withOption.version}"`);
    expect(((await one.json()) as AttrJson).options.map((o) => o.code)).toEqual(['one']);
    const list = (await (
      await call(a.routes.attributesList, 'GET', ATTRS, { cookie: a.reader.cookie })
    ).json()) as { items: AttrJson[]; nextCursor: null };
    expect(list.nextCursor).toBeNull();
    expect(list.items.some((i) => i.id === attr.id)).toBe(true);
    const missing = await call(a.routes.attributeGet, 'GET', `${ATTRS}/x`, {
      cookie: a.reader.cookie,
      params: { id: crypto.randomUUID() },
    });
    expect(missing.status).toBe(404);
  });

  it('updates with If-Match; stale or missing If-Match changes nothing', async () => {
    const attr = await makeAttribute(a, { type: 'number' });
    const ok = await patch(attr, { unit: 'cm', translations: { en: { name: 'Length' } } });
    expect(ok.status).toBe(200);
    const updated = (await ok.json()) as AttrJson;
    expect(updated.unit).toBe('cm');
    expect(updated.version).toBeGreaterThan(attr.version);
    expect(updated.translations.en?.name).toBe('Length');
    await expectProblem(await patch(attr, { unit: 'mm' }), 412, 'version-mismatch');
    const none = await patch(attr, { unit: 'mm' }, null);
    expect((await expectProblem(none, 422, 'validation')).errors?.[0]?.pointer).toBe(
      '/headers/if-match',
    );
    expect((await getAttr(a, attr.id)).unit).toBe('cm');
    expect(await auditRows(a, 'attribute.update', attr.id)).toHaveLength(1);
  });

  it('en: null removes the English name; an empty patch and a code change are 422', async () => {
    const attr = await makeAttribute(a, { translations: { az: { name: 'A' }, en: { name: 'B' } } });
    const res = await patch(attr, { translations: { en: null } });
    expect(((await res.json()) as AttrJson).translations.en).toBeNull();
    await expectProblem(await patch(attr, {}), 422, 'validation');
    await expectProblem(await patch(attr, { code: 'new_code' }), 422, 'validation');
  });

  it('applies the type rules to the merged state on update', async () => {
    const attr = await makeAttribute(a, { type: 'number', unit: 'kq' });
    const res = await patch(attr, { type: 'text' });
    expect((await expectProblem(res, 422, 'validation')).errors?.[0]?.pointer).toBe('/body/unit');
    const sel = await makeAttribute(a, { type: 'single_select', isVariantAxis: true });
    const multi = await patch(sel, { type: 'multi_select' });
    expect((await expectProblem(multi, 422, 'validation')).errors?.[0]?.pointer).toBe(
      '/body/isVariantAxis',
    );
  });

  it('changing to a non-select type with options is 422 has-options', async () => {
    const withOption = await makeOption(a, await makeAttribute(a));
    const res = await patch(withOption, { type: 'boolean' });
    expect((await expectProblem(res, 422, 'validation')).errors?.[0]?.code).toBe('has-options');
  });

  it('a type change once products use the attribute is 409 in-use, nothing written', async () => {
    const attr = await makeAttribute(a, { type: 'boolean' });
    await useAttribute(attr);
    const res = await patch(attr, { type: 'number' });
    expect((await expectProblem(res, 409, 'conflict')).errors?.[0]?.code).toBe('in-use');
    expect((await getAttr(a, attr.id)).type).toBe('boolean');
    expect(await auditRows(a, 'attribute.update', attr.id)).toHaveLength(0);
    // Another field of the same attribute is still editable.
    expect((await patch(attr, { showOnPdp: true })).status).toBe(200);
  });

  it('changing the axis flag of a used select attribute is 409 in-use', async () => {
    const withOption = await makeOption(a, await makeAttribute(a));
    await useAttribute(withOption, withOption.options[0]?.id);
    const res = await patch(withOption, { isVariantAxis: true });
    expect((await expectProblem(res, 409, 'conflict')).errors?.[0]?.code).toBe('in-use');
  });

  it('deletes an unused attribute (with its options); a used one is 409 in-use', async () => {
    const free = await makeOption(a, await makeAttribute(a));
    expect((await del(free)).status).toBe(204);
    expect(await auditRows(a, 'attribute.delete', free.id)).toHaveLength(1);
    const gone = await call(a.routes.attributeGet, 'GET', ATTRS, {
      cookie: a.reader.cookie,
      params: { id: free.id },
    });
    expect(gone.status).toBe(404);

    const used = await makeAttribute(a, { type: 'boolean' });
    await useAttribute(used);
    const res = await del(used);
    expect((await expectProblem(res, 409, 'conflict')).errors?.[0]?.code).toBe('in-use');
    expect(await auditRows(a, 'attribute.delete', used.id)).toHaveLength(0);
    expect((await getAttr(a, used.id)).id).toBe(used.id);
  });

  it('delete needs If-Match; a reader cannot write', async () => {
    const attr = await makeAttribute(a);
    expect((await del(attr, null)).status).toBe(422);
    expect((await del(attr, attr.version + 1)).status).toBe(412);
    await expectProblem(
      await create({ code: uniqCode('ro_'), type: 'text', translations: tr('X') }, a.reader),
      403,
      'forbidden',
    );
  });
});
