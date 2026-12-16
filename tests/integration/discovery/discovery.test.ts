import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  DiscoveryFlowDto,
  PublicDiscovery,
  PublicDiscoveryResults,
} from '@/contracts/discovery';
import { createPublicDiscoveryRoutes } from '@/server/discovery';
import { hostReq, ORIGIN } from '../../helpers/http';
import { adminRequest, CURSOR_KEY, signedIn } from '../../helpers/staff';
import { auditRows } from '../catalog-products/helpers';
import {
  createPublicEnv,
  listOk,
  restrictCategory,
  seedCategory,
  seedProduct,
  setProductStatus,
  enableCategorySales,
  setGlobalSwitch,
  type PublicEnv,
} from '../catalog-public/helpers';

const BASE = '/api/v1/admin/discovery-flows';
const MISSING = '00000000-0000-7000-8000-000000000000';
let e: PublicEnv;
let pub: ReturnType<typeof createPublicDiscoveryRoutes>;
let editor: Awaited<ReturnType<typeof signedIn>>;
let catA: { id: string; slug: string };
let catB: { id: string; slug: string };
/** Ids of the visible products, cheapest first. */
let visible: string[];

type Handler = (request: Request, ctx?: never) => Promise<Response>;
const R = () => e.c.env.discovery;

function send(
  handler: Handler,
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  o: { cookie?: string; id?: string; stepId?: string; body?: unknown; ifMatch?: number } = {},
): Promise<Response> {
  const path = [BASE, o.id, o.stepId ? `steps/${o.stepId}` : undefined].filter(Boolean).join('/');
  const request = adminRequest(path, {
    method,
    cookie: o.cookie ?? editor.cookie,
    headers: o.ifMatch === undefined ? {} : { 'if-match': `"${String(o.ifMatch)}"` },
    ...(method === 'GET' ? {} : { body: o.body ?? {} }),
  });
  const params = { ...(o.id ? { id: o.id } : {}), ...(o.stepId ? { stepId: o.stepId } : {}) };
  return handler(request, { params: Promise.resolve(params) } as never);
}

async function ok(res: Promise<Response>, status = 200): Promise<DiscoveryFlowDto> {
  const r = await res;
  if (r.status !== status) throw new Error(`${r.status} ${await r.text()}`);
  return (await r.json()) as DiscoveryFlowDto;
}

const label = (text: string) => ({ az: { label: text } });
const catStep = (title: string, ids: string[], selection = 'single') => ({
  type: 'category_set',
  selection,
  translations: { az: { title }, en: { title: `${title} en` } },
  options: ids.map((categoryId, i) => ({ categoryId, translations: label(`${title} ${i}`) })),
});
const priceStep = (bands: [number | null, number | null][]) => ({
  type: 'price_band',
  selection: 'single',
  translations: { az: { title: 'Budce' } },
  options: bands.map(([minMinor, maxMinor], i) => ({
    minMinor,
    maxMinor,
    translations: label(`Budce ${i}`),
  })),
});

const create = () => ok(send(R().flowCreate, 'POST', { body: { name: 'Axin' } }), 201);
const addStep = (f: DiscoveryFlowDto, body: unknown) =>
  ok(send(R().stepCreate, 'POST', { id: f.id, ifMatch: f.version, body }), 201);
const activate = (f: DiscoveryFlowDto) =>
  ok(send(R().flowActivate, 'POST', { id: f.id, ifMatch: f.version }));

const results = (query = '') =>
  pub.results(hostReq(`${ORIGIN}/api/v1/discovery/results${query ? `?${query}` : ''}`));
async function resultsOk(options: string[] = [], extra = ''): Promise<PublicDiscoveryResults> {
  const q = [...options.map((o) => `option=${o}`), extra].filter(Boolean).join('&');
  const res = await results(q);
  if (res.status !== 200) throw new Error(`results ${res.status} ${await res.text()}`);
  return (await res.json()) as PublicDiscoveryResults;
}
const ids = (r: { items: readonly { id: string }[] }) => r.items.map((i) => i.id);
const optionIds = (f: DiscoveryFlowDto, step: number) =>
  f.steps[step]?.options.map((o) => o.id) ?? [];

beforeAll(async () => {
  e = await createPublicEnv();
  pub = createPublicDiscoveryRoutes({ deps: e.c.env.deps, cursorKey: CURSOR_KEY });
  editor = await signedIn(e.c.env, 'Discovery Editor', ['catalog.read', 'discovery.write']);
  catA = await seedCategory(e);
  catB = await seedCategory(e);
  const restricted = await seedCategory(e);
  const add = async (categoryId: string, priceMinor: number) =>
    (await seedProduct(e, { categoryId, priceMinor, stock: 5 })).id;
  const a1 = await add(catA.id, 1000);
  const a2 = await add(catA.id, 2000);
  const a3 = await add(catA.id, 3000);
  const b1 = await add(catB.id, 4000);
  const b2 = await add(catB.id, 9000);
  visible = [a1, a2, a3, b1, b2];
  const hidden = await add(catA.id, 1500);
  await setProductStatus(e, hidden, 'draft');
  await add(restricted.id, 1100);
  await restrictCategory(e, restricted.id);
}, 120_000);
afterAll(async () => {
  await e.close();
});

describe('public discovery without an active flow', () => {
  it('answers an empty state, lists everything visible, and rejects option ids', async () => {
    const res = await pub.flowGet(hostReq(`${ORIGIN}/api/v1/discovery`));
    expect(await res.json()).toEqual({ flow: null });
    expect(ids(await resultsOk())).toEqual(visible);
    expect((await results(`option=${MISSING}`)).status).toBe(422);
  });
});

describe('admin discovery flows', () => {
  it('enforces permissions, If-Match, activation rules and writes audit rows', async () => {
    const body = { name: 'x' };
    expect((await send(R().flowCreate, 'POST', { cookie: '', body })).status).toBe(401);
    expect((await send(R().flowCreate, 'POST', { cookie: e.c.reader.cookie, body })).status).toBe(
      403,
    );

    // catalog.write alone does not manage discovery flows.
    expect((await send(R().flowCreate, 'POST', { cookie: e.c.writer.cookie, body })).status).toBe(
      403,
    );

    let f = await create();
    const act = (flow: DiscoveryFlowDto) =>
      send(R().flowActivate, 'POST', { id: flow.id, ifMatch: flow.version });
    expect((await act(f)).status).toBe(422);
    const v1 = f.version;
    f = await addStep(f, catStep('Kime', [catA.id]));
    expect(f.version).toBeGreaterThan(v1);
    const rename = { name: 'y' };
    expect((await send(R().flowPatch, 'PATCH', { id: f.id, body: rename })).status).toBe(422);
    expect(
      (await send(R().flowPatch, 'PATCH', { id: f.id, ifMatch: v1, body: rename })).status,
    ).toBe(412);
    // One active option is not enough.
    expect((await act(f)).status).toBe(422);
    const stepId = f.steps[0]!.id;
    const kept = f.steps[0]!.options[0]!.id;
    const two = catStep('Kime', [catA.id, catB.id]);
    f = await ok(
      send(R().stepReplace, 'PUT', {
        id: f.id,
        stepId,
        ifMatch: f.version,
        body: { ...two, options: [{ ...two.options[0], id: kept }, two.options[1]] },
      }),
    );
    expect(f.steps[0]!.options[0]!.id).toBe(kept);
    expect(f.steps[0]!.options.map((o) => o.matchingProducts)).toEqual([3, 2]);
    f = await activate(f);
    expect(f.status).toBe('active');

    // An active flow cannot be edited into an invalid state, and cannot be deleted.
    const at = { id: f.id, stepId, ifMatch: f.version };
    expect(
      (await send(R().stepReplace, 'PUT', { ...at, body: catStep('Kime', [catA.id]) })).status,
    ).toBe(422);
    expect((await send(R().stepDelete, 'DELETE', at)).status).toBe(422);
    expect((await send(R().flowDelete, 'DELETE', { id: f.id, ifMatch: f.version })).status).toBe(
      409,
    );
    expect((await ok(send(R().flowGet, 'GET', { id: f.id }))).steps[0]!.options).toHaveLength(2);

    // Activating another flow archives this one.
    let g = await create();
    g = await addStep(g, catStep('Yeni', [catA.id, catB.id]));
    await activate(g);
    const old = await ok(send(R().flowGet, 'GET', { id: f.id }));
    expect(old.status).toBe('archived');
    expect((await send(R().flowDelete, 'DELETE', { id: f.id, ifMatch: old.version })).status).toBe(
      204,
    );

    for (const action of [
      'discovery_flow.create',
      'discovery_step.create',
      'discovery_step.update',
      'discovery_flow.activate',
      'discovery_flow.delete',
    ]) {
      expect(await auditRows(e.c, action, f.id), action).not.toHaveLength(0);
    }
  });

  it('rejects unknown references and reorders steps', async () => {
    let f = await create();
    for (const body of [
      catStep('x', [MISSING]),
      { ...catStep('x', []), type: 'attribute', attributeId: MISSING },
      { ...priceStep([[null, 1]]), selection: 'multi' },
      priceStep([[5, 5]]),
    ]) {
      const res = await send(R().stepCreate, 'POST', { id: f.id, ifMatch: f.version, body });
      expect(res.status).toBe(422);
    }
    f = await addStep(f, catStep('one', [catA.id]));
    f = await addStep(f, priceStep([[null, 2000]]));
    const [first, second] = f.steps.map((s) => s.id) as [string, string];
    const order = (list: string[]) =>
      send(R().stepsOrder, 'PUT', { id: f.id, ifMatch: f.version, body: { ids: list } });
    expect((await order([first])).status).toBe(422);
    f = await ok(order([second, first]));
    expect(f.steps.map((s) => s.id)).toEqual([second, first]);
  });
});

describe('public discovery results', () => {
  let f: DiscoveryFlowDto;
  beforeAll(async () => {
    f = await create();
    f = await addStep(f, catStep('Kime', [catA.id, catB.id], 'multi'));
    f = await addStep(
      f,
      priceStep([
        [null, 3000],
        [3001, null],
        [1, 2],
      ]),
    );
    f = await activate(f);
  });

  it('serves the active flow', async () => {
    const res = await pub.flowGet(hostReq(`${ORIGIN}/api/v1/discovery?locale=en`));
    const body = (await res.json()) as PublicDiscovery;
    expect(body.flow?.id).toBe(f.id);
    expect(body.flow?.steps.map((s) => s.title)).toEqual(['Kime en', 'Budce']);
    expect(body.flow?.steps[0]?.options.map((o) => o.id)).toEqual(optionIds(f, 0));
  });

  it('matches the listing filters, ORs within a step, ANDs across steps, sorts by price', async () => {
    const [a, b] = optionIds(f, 0) as [string, string];
    const [cheap] = optionIds(f, 1) as [string];
    const onlyA = await resultsOk([a]);
    const listing = await listOk(e, `category=${catA.slug}&sort=price`);
    expect(onlyA.items).toEqual(listing.items);
    expect(ids(await resultsOk([a, b]))).toEqual(visible);
    const both = await resultsOk([a, b, cheap]);
    expect(ids(both)).toEqual(visible.slice(0, 3));
    expect(both.total).toBe(3);
    expect(both.relaxedStepIds).toEqual([]);
    expect(both.stepCounts).toEqual([
      { stepId: f.steps[0]!.id, count: 5 },
      { stepId: f.steps[1]!.id, count: 3 },
    ]);
  });

  it('pages with a cursor bound to the answers', async () => {
    const first = await resultsOk([], 'limit=2');
    const next = await resultsOk([], `limit=2&cursor=${first.nextCursor}`);
    expect([...ids(first), ...ids(next)]).toEqual(visible.slice(0, 4));
    expect(next.total).toBeUndefined();
    const [a] = optionIds(f, 0) as [string];
    expect((await results(`option=${a}&cursor=${first.nextCursor}`)).status).toBe(422);
  });

  it('relaxes from the last answered step unless relax=false, never showing hidden items', async () => {
    const [a, b] = optionIds(f, 0) as [string, string];
    const [, , none] = optionIds(f, 1) as [string, string, string];
    // catB holds 2 products: below the minimum even alone, so both steps are dropped.
    const all = await resultsOk([b, none]);
    expect(all.relaxedStepIds).toEqual([f.steps[0]!.id, f.steps[1]!.id]);
    expect(ids(all)).toEqual(visible);
    const lastOnly = await resultsOk([a, none]);
    expect(lastOnly.relaxedStepIds).toEqual([f.steps[1]!.id]);
    expect(ids(lastOnly)).toEqual(visible.slice(0, 3));
    const strict = await resultsOk([a, none], 'relax=false');
    expect(strict.items).toEqual([]);
    expect(strict.relaxedStepIds).toEqual([]);
  });

  it('answers 422 for unknown, inactive or conflicting option ids', async () => {
    const [cheap, dear] = optionIds(f, 1) as [string, string];
    for (const q of [
      `option=${MISSING}`,
      'option=nope',
      `option=${cheap}&option=${dear}`,
      'relax=maybe',
    ]) {
      expect((await results(q)).status, q).toBe(422);
    }
    const step = f.steps[1]!;
    f = await ok(
      send(R().stepReplace, 'PUT', {
        id: f.id,
        stepId: step.id,
        ifMatch: f.version,
        body: {
          type: 'price_band',
          selection: 'single',
          translations: { az: { title: 'Budce' } },
          options: step.options.map((o, i) => ({
            id: o.id,
            isActive: i !== 2,
            minMinor: o.minMinor,
            maxMinor: o.maxMinor,
            translations: label(`Budce ${i}`),
          })),
        },
      }),
    );
    expect((await results(`option=${optionIds(f, 1)[2]}`)).status).toBe(422);
  });
});

describe('options targeting hidden categories', () => {
  it('are not listed, drop an emptied step, and are unknown to results', async () => {
    const restricted = await seedCategory(e);
    const draft = await seedCategory(e, { status: 'draft' });
    await restrictCategory(e, restricted.id);
    let f = await create();
    f = await addStep(f, catStep('Mixed', [catA.id, restricted.id, draft.id]));
    f = await addStep(f, catStep('Hidden', [restricted.id, draft.id]));
    f = await activate(f);
    const read = async () => {
      const res = await pub.flowGet(hostReq(`${ORIGIN}/api/v1/discovery`));
      return ((await res.json()) as PublicDiscovery).flow?.steps ?? [];
    };
    const [open, closed, unpublished] = optionIds(f, 0) as [string, string, string];
    const steps = await read();
    expect(steps.map((s) => s.title)).toEqual(['Mixed']);
    expect(steps[0]?.options.map((o) => o.id)).toEqual([open]);
    for (const id of [closed, unpublished, ...optionIds(f, 1)]) {
      expect((await results(`option=${id}`)).status).toBe(422);
    }
    expect((await results(`option=${open}`)).status).toBe(200);

    // Enabling sales makes the restricted option public again, as in `/categories`.
    await setGlobalSwitch(e, true);
    await enableCategorySales(e, restricted.id);
    expect((await read()).map((s) => s.title)).toEqual(['Mixed', 'Hidden']);
    expect((await results(`option=${closed}`)).status).toBe(200);
    await setGlobalSwitch(e, false);
  });
});

describe('attribute steps', () => {
  it('filters by attribute option and blocks deleting a referenced attribute', async () => {
    const attributes = () => e.c.env.attributes;
    const cookie = () => e.c.writer.cookie;
    const created = await attributes().attributeCreate(
      adminRequest('/api/v1/admin/attributes', {
        cookie: cookie(),
        body: {
          code: 'd_interest',
          type: 'single_select',
          isDiscovery: true,
          translations: { az: { name: 'Maraq' } },
        },
      }),
    );
    interface Attr {
      id: string;
      version: number;
      options: { id: string }[];
    }
    let attribute = (await created.json()) as Attr;
    const ctx = () => ({ params: Promise.resolve({ id: attribute.id }) }) as never;
    for (const code of ['one', 'two']) {
      const res = await attributes().optionCreate(
        adminRequest(`/api/v1/admin/attributes/${attribute.id}/options`, {
          cookie: cookie(),
          headers: { 'if-match': `"${attribute.version}"` },
          body: { code, translations: { az: { label: code } } },
        }),
        ctx(),
      );
      expect(res.status).toBeLessThan(300);
      const read = await attributes().attributeGet(
        adminRequest(`/api/v1/admin/attributes/${attribute.id}`, {
          method: 'GET',
          cookie: cookie(),
        }),
        ctx(),
      );
      attribute = (await read.json()) as Attr;
    }
    let f = await create();
    f = await addStep(f, {
      type: 'attribute',
      attributeId: attribute.id,
      selection: 'multi',
      translations: { az: { title: 'Maraq' } },
      options: attribute.options.map((o) => ({
        attributeOptionId: o.id,
        translations: label('m'),
      })),
    });
    f = await activate(f);
    expect(f.steps[0]!.options.map((o) => o.matchingProducts)).toEqual([0, 0]);
    expect((await resultsOk(optionIds(f, 0), 'relax=false')).items).toEqual([]);
    const del = await attributes().attributeDelete(
      adminRequest(`/api/v1/admin/attributes/${attribute.id}`, {
        method: 'DELETE',
        cookie: cookie(),
        headers: { 'if-match': `"${attribute.version}"` },
        body: {},
      }),
      ctx(),
    );
    expect(del.status).toBe(409);
  });
});
