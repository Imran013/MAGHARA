import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  defineRoute,
  json,
  storefrontBody,
  toDto,
  zId,
  zQuantity,
  zSlug,
  zText,
} from '@/server/http';
import { makeDeps, post } from '../../helpers/http';

const Body = storefrontBody({
  variantId: zId,
  quantity: zQuantity(20),
  note: zText({ max: 20, multiline: true }).optional(),
});

function route() {
  const t = makeDeps();
  return defineRoute({
    route: '/api/v1/cart/lines',
    auth: 'public',
    input: { body: Body },
    deps: t.deps,
    handler: ({ body }) => json(body),
  });
}

const VARIANT = '0190a3b4-5c6d-7e8f-9a0b-1c2d3e4f5a6b';

async function problem(res: Response) {
  return (await res.json()) as { errors?: { pointer: string; code: string }[] };
}

describe('VC-M0-14 validation helpers', () => {
  it('accepts a valid body', async () => {
    const res = await route()(post('/api/v1/cart/lines', { variantId: VARIANT, quantity: 2 }));
    expect(res.status).toBe(200);
  });

  it('rejects an unknown field with a pointer', async () => {
    const res = await route()(
      post('/api/v1/cart/lines', { variantId: VARIANT, quantity: 2, extra: 1 }),
    );
    expect(res.status).toBe(422);
    expect((await problem(res)).errors?.map((e) => e.pointer)).toEqual(['/body']);
  });

  it.each([1.5, '1', -1, 0, 1e9, null, true, 9007199254740993])(
    'rejects quantity %j',
    async (quantity) => {
      const res = await route()(post('/api/v1/cart/lines', { variantId: VARIANT, quantity }));
      expect(res.status).toBe(422);
      expect((await problem(res)).errors?.[0]?.pointer).toBe('/body/quantity');
    },
  );

  it('rejects a string over its max with 422', async () => {
    const res = await route()(
      post('/api/v1/cart/lines', { variantId: VARIANT, quantity: 1, note: 'x'.repeat(21) }),
    );
    expect(res.status).toBe(422);
  });

  it('rejects a __proto__ key (strict) and does not pollute Object.prototype', async () => {
    const res = await route()(
      post(
        '/api/v1/cart/lines',
        `{"variantId":"${VARIANT}","quantity":1,"__proto__":{"polluted":true}}`,
      ),
    );
    expect(res.status).toBe(422);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('strips control and bidi characters and trims, bounded by max', async () => {
    const res = await route()(
      post('/api/v1/cart/lines', {
        variantId: VARIANT,
        quantity: 1,
        note: '  Salam‮\u0000\nDünya \u0007 ',
      }),
    );
    expect(((await res.json()) as { note: string }).note).toBe('Salam\nDünya');
  });

  it('applies min after sanitising (only control characters is empty)', () => {
    expect(zText({ max: 10, min: 1 }).safeParse('‮\u0000 ').success).toBe(false);
    expect(zText({ max: 10 }).safeParse('‮').data).toBe('');
  });

  it('validates path-style formats', () => {
    expect(zSlug.safeParse('kisi-ucun-hediyye').success).toBe(true);
    for (const bad of ['Kişi', 'a_b', 'a/b', '', 'x'.repeat(81), '../etc']) {
      expect(zSlug.safeParse(bad).success).toBe(false);
    }
    expect(zId.safeParse('not-a-uuid').success).toBe(false);
  });
});

describe('SEC-17 actor-specific contracts', () => {
  it.each([
    'price',
    'priceMinor',
    'unitPriceMinor',
    'totalMinor',
    'total',
    'discount',
    'discountMinor',
    'status',
    'emailVerified',
    'role',
    'permissions',
    'isTest',
    'customerId',
  ])('storefrontBody refuses a schema that accepts %s', (field) => {
    expect(() => storefrontBody({ [field]: z.string() })).toThrow(/server-owned/);
  });

  it('allows ordinary client-owned fields, including a coupon code', () => {
    expect(() => storefrontBody({ couponCode: z.string(), quantity: zQuantity(5) })).not.toThrow();
  });

  it('toDto copies only the listed fields and refuses secret columns', () => {
    const row = { id: 'a', name: 'n', passwordHash: 'h', totpSecretEnc: 's', tokenHash: 't' };
    expect(toDto(row, ['id', 'name'] as const)).toEqual({ id: 'a', name: 'n' });
    // @ts-expect-error passwordHash must never be selectable by accident in review; runtime refuses it
    expect(() => toDto({ ...row }, ['id', 'passwordHash', 'x'])).toThrow(/must not expose/);
    expect(() => toDto(row, ['totpSecretEnc'] as const)).toThrow(/must not expose/);
    expect(() => toDto(row, ['tokenHash'] as const)).toThrow(/must not expose/);
  });
});
