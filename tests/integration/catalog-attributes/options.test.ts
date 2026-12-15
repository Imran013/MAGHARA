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
const opts = (attr: Ref) => `${ATTRS}/${attr.id}/options`;

const createOpt = (attr: Ref, body: unknown, ifMatch: number | null = attr.version) =>
  call(a.routes.optionCreate, 'POST', opts(attr), {
    cookie: a.writer.cookie,
    body,
    ifMatch,
    params: { id: attr.id },
  });
const patchOpt = (
  attr: Ref,
  optionId: string,
  body: unknown,
  ifMatch: number | null = attr.version,
) =>
  call(a.routes.optionPatch, 'PATCH', `${opts(attr)}/${optionId}`, {
    cookie: a.writer.cookie,
    body,
    ifMatch,
    params: { id: attr.id, optionId },
  });
const delOpt = (attr: Ref, optionId: string, ifMatch: number | null = attr.version) =>
  call(a.routes.optionDelete, 'DELETE', `${opts(attr)}/${optionId}`, {
    cookie: a.writer.cookie,
    ifMatch,
    params: { id: attr.id, optionId },
  });
const order = (attr: Ref, optionIds: string[], ifMatch: number | null = attr.version) =>
  call(a.routes.optionsOrder, 'PUT', `${opts(attr)}/order`, {
    cookie: a.writer.cookie,
    body: { optionIds },
    ifMatch,
    params: { id: attr.id },
  });
const label = (l: string) => ({ az: { label: l } });

describe('attribute options', () => {
  it('creates with the attribute If-Match: 201, new ETag, version bumped, one audit row', async () => {
    const attr = await makeAttribute(a);
    const res = await createOpt(attr, {
      code: 'red',
      translations: { az: { label: 'Qırmızı' }, en: { label: 'Red' } },
    });
    expect(res.status).toBe(201);
    const next = (await res.json()) as AttrJson;
    expect(next.version).toBeGreaterThan(attr.version);
    expect(res.headers.get('etag')).toBe(`"${next.version}"`);
    const option = next.options[0];
    expect(option).toMatchObject({ code: 'red', position: 0 });
    expect(option?.translations.en?.label).toBe('Red');
    expect(res.headers.get('location')).toBe(`${opts(attr)}/${option?.id}`);
    const audit = await auditRows(a, 'attribute_option.create', option?.id);
    expect(audit).toHaveLength(1);
    expect(audit[0]?.permission).toBe('catalog.write');
  });

  it('appends options at the end; a duplicate code is 409 code-taken with nothing written', async () => {
    const attr = await makeAttribute(a);
    const one = await makeOption(a, attr, 'a1');
    const two = await makeOption(a, one, 'a2');
    expect(two.options.map((o) => [o.code, o.position])).toEqual([
      ['a1', 0],
      ['a2', 1],
    ]);
    const dup = await createOpt(two, { code: 'a1', translations: label('X') });
    expect((await expectProblem(dup, 409, 'conflict')).errors?.[0]).toMatchObject({
      pointer: '/body/code',
      code: 'code-taken',
    });
    const after = await getAttr(a, attr.id);
    expect(after.options).toHaveLength(2);
    expect(after.version).toBe(two.version);
  });

  it('options on a non-select attribute are 422; stale or missing If-Match is 412 / 422', async () => {
    const num = await makeAttribute(a, { type: 'number' });
    const res = await createOpt(num, { code: 'x', translations: label('X') });
    expect((await expectProblem(res, 422, 'validation')).errors?.[0]?.code).toBe('not-select-type');
    const attr = await makeAttribute(a);
    await expectProblem(
      await createOpt(attr, { code: 'x', translations: label('X') }, attr.version + 1),
      412,
      'version-mismatch',
    );
    const none = await createOpt(attr, { code: 'x', translations: label('X') }, null);
    expect((await expectProblem(none, 422, 'validation')).errors?.[0]?.pointer).toBe(
      '/headers/if-match',
    );
    const after = await getAttr(a, attr.id);
    expect(after.options).toHaveLength(0);
    expect(after.version).toBe(attr.version);
  });

  it('rejects unknown keys and an invalid code with 422', async () => {
    const attr = await makeAttribute(a);
    await expectProblem(
      await createOpt(attr, { code: 'x', translations: label('X'), extra: 1 }),
      422,
      'validation',
    );
    await expectProblem(
      await createOpt(attr, { code: '-bad', translations: label('X') }),
      422,
      'validation',
    );
  });

  it('updates code and labels; en: null removes the English label; unknown option is 404', async () => {
    const attr = await makeOption(a, await makeAttribute(a), 'blue');
    const optionId = attr.options[0]?.id ?? '';
    const res = await patchOpt(attr, optionId, {
      code: 'navy',
      translations: { az: { label: 'Tünd mavi' }, en: { label: 'Navy' } },
    });
    expect(res.status).toBe(200);
    const next = (await res.json()) as AttrJson;
    expect(next.options[0]).toMatchObject({ code: 'navy' });
    expect(next.options[0]?.translations.en?.label).toBe('Navy');
    const cleared = (await (
      await patchOpt(next, optionId, { translations: { en: null } })
    ).json()) as AttrJson;
    expect(cleared.options[0]?.translations.en).toBeNull();
    const audit = await auditRows(a, 'attribute_option.update', optionId);
    expect(audit).toHaveLength(2);
    await expectProblem(
      await patchOpt(cleared, crypto.randomUUID(), { code: 'zz' }),
      404,
      'not-found',
    );
    await expectProblem(await patchOpt(attr, optionId, { code: 'late' }), 412, 'version-mismatch');
  });

  it('deletes an unused option; one used by a product value is 409 in-use', async () => {
    const attr = await makeOption(a, await makeOption(a, await makeAttribute(a), 'free'), 'used');
    const [free, used] = attr.options;
    const [product] = await a.env.handle.db
      .insert(products)
      .values({ kind: 'standard' })
      .returning();
    await a.env.handle.db.insert(productAttributeValues).values({
      productId: product?.id ?? '',
      attributeId: attr.id,
      attributeType: attr.type,
      attributeIsVariantAxis: attr.isVariantAxis,
      optionId: used?.id ?? '',
    });

    const blocked = await delOpt(attr, used?.id ?? '');
    expect((await expectProblem(blocked, 409, 'conflict')).errors?.[0]?.code).toBe('in-use');
    expect(await auditRows(a, 'attribute_option.delete', used?.id)).toHaveLength(0);
    expect((await getAttr(a, attr.id)).version).toBe(attr.version);

    const ok = await delOpt(attr, free?.id ?? '');
    expect(ok.status).toBe(200);
    const next = (await ok.json()) as AttrJson;
    expect(next.options.map((o) => o.code)).toEqual(['used']);
    expect(await auditRows(a, 'attribute_option.delete', free?.id)).toHaveLength(1);
  });

  it('reorders: every option id exactly once, stale version is 412', async () => {
    let attr = await makeAttribute(a);
    for (const code of ['o1', 'o2', 'o3']) attr = await makeOption(a, attr, code);
    const ids = attr.options.map((o) => o.id);
    const [i1, i2, i3] = ids as [string, string, string];

    for (const bad of [
      [i1, i2],
      [i1, i2, i2],
      [i1, i2, crypto.randomUUID()],
      [i1, i2, i3, i1],
    ]) {
      const res = await order(attr, bad);
      expect((await expectProblem(res, 422, 'validation')).errors?.[0]?.code).toBe(
        'options-mismatch',
      );
    }
    await expectProblem(await order(attr, [i3, i2, i1], attr.version + 1), 412, 'version-mismatch');
    expect((await getAttr(a, attr.id)).options.map((o) => o.id)).toEqual(ids);

    const res = await order(attr, [i3, i1, i2]);
    expect(res.status).toBe(200);
    const next = (await res.json()) as AttrJson;
    expect(next.options.map((o) => [o.id, o.position])).toEqual([
      [i3, 0],
      [i1, 1],
      [i2, 2],
    ]);
    expect(next.version).toBeGreaterThan(attr.version);
    expect(await auditRows(a, 'attribute_option.reorder', attr.id)).toHaveLength(1);
  });

  it('a reader cannot write options', async () => {
    const attr = await makeAttribute(a);
    const res = await call(a.routes.optionCreate, 'POST', opts(attr), {
      cookie: a.reader.cookie,
      body: { code: 'x', translations: label('X') },
      ifMatch: attr.version,
      params: { id: attr.id },
    });
    await expectProblem(res, 403, 'forbidden');
  });
});
