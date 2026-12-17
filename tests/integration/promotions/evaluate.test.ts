import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  allocateLargestRemainder,
  evaluatePromotions,
  normalizeCouponCode,
  type PromotionInput,
  type PromotionLine,
} from '@/server/promotions';

const NOW = new Date('2026-12-17T10:00:00Z');
const base: PromotionInput = {
  id: 'p1',
  name: 'Promo',
  kind: 'order_percent',
  value: 1000,
  minOrderMinor: 0,
  startsAt: new Date('2026-12-01T00:00:00Z'),
  endsAt: null,
  status: 'active',
  isAutomatic: true,
  targets: { productIds: [], categoryIds: [] },
  coupons: [],
};
const promo = (o: Partial<PromotionInput>): PromotionInput => ({ ...base, ...o });
const line = (productId: string, unit: number, qty = 1, categoryIds: string[] = []) => ({
  productId,
  categoryIds,
  unitPriceMinor: unit,
  quantity: qty,
});
const lines = [line('a', 500, 2), line('b', 333, 1)]; // subtotal 1333
const run = (promotions: PromotionInput[], extra: { coupon?: string; now?: Date } = {}) =>
  evaluatePromotions({
    lines,
    deliveryMinor: 300,
    now: extra.now ?? NOW,
    promotions,
    enteredCoupon: extra.coupon,
  });

describe('evaluatePromotions kinds', () => {
  it('order percent allocates over lines', () => {
    const r = run([promo({})]);
    expect(r.orderDiscountMinor).toBe(133);
    expect(r.lineDiscountMinor.reduce((a, b) => a + b, 0)).toBe(133);
    expect(r.applied?.source).toBe('automatic');
  });
  it('order fixed is capped at the subtotal', () => {
    const r = run([promo({ kind: 'order_fixed', value: 99999 })]);
    expect(r.orderDiscountMinor).toBe(1333);
  });
  it('product percent only touches targeted products and categories', () => {
    const r = run([
      promo({
        kind: 'product_percent',
        value: 5000,
        targets: { productIds: ['b'], categoryIds: [] },
      }),
    ]);
    expect(r.lineDiscountMinor).toEqual([0, 166]);
    const c = evaluatePromotions({
      lines: [line('a', 100, 1, ['cat']), line('b', 100)],
      deliveryMinor: 0,
      now: NOW,
      promotions: [
        promo({
          kind: 'product_fixed',
          value: 30,
          targets: { productIds: [], categoryIds: ['cat'] },
        }),
      ],
    });
    expect(c.lineDiscountMinor).toEqual([30, 0]);
  });
  it('product kind with no matching line is not applicable', () => {
    const r = run([
      promo({
        kind: 'product_fixed',
        value: 10,
        targets: { productIds: ['zzz'], categoryIds: [] },
      }),
    ]);
    expect(r.applied).toBeNull();
  });
  it('free delivery discounts delivery only', () => {
    const r = run([promo({ kind: 'free_delivery', value: null })]);
    expect(r).toMatchObject({ deliveryDiscountMinor: 300, orderDiscountMinor: 0 });
  });
});

describe('eligibility', () => {
  it('window start inclusive, end exclusive', () => {
    const p = promo({ startsAt: NOW, endsAt: new Date(NOW.getTime() + 1000) });
    expect(run([p]).applied).not.toBeNull();
    expect(run([p], { now: new Date(NOW.getTime() - 1) }).applied).toBeNull();
    expect(run([p], { now: new Date(NOW.getTime() + 1000) }).applied).toBeNull();
  });
  it('min order uses the subtotal, inclusive', () => {
    expect(run([promo({ minOrderMinor: 1333 })]).applied).not.toBeNull();
    expect(run([promo({ minOrderMinor: 1334 })]).applied).toBeNull();
  });
  it('inactive status is ignored', () => {
    expect(run([promo({ status: 'draft' })]).applied).toBeNull();
  });
});

describe('best single promotion and coupon', () => {
  const coupon = { id: 'c1', code: 'SAVE20', status: 'active' };
  const couponPromo = (value: number) =>
    promo({ id: 'p2', name: 'Coupon', isAutomatic: false, value, coupons: [coupon] });
  it('picks the best automatic only', () => {
    const r = run([promo({ id: 'a1', value: 500 }), promo({ id: 'a2', value: 2000 })]);
    expect(r.applied?.promotionId).toBe('a2');
  });
  it('coupon wins only when strictly larger', () => {
    const auto = promo({ value: 2000 });
    const win = run([auto, couponPromo(3000)], { coupon: ' save20 ' });
    expect(win.applied).toMatchObject({ source: 'coupon', codeSnapshot: 'SAVE20', couponId: 'c1' });
    expect(win.couponOutcome).toBe('applied');
    const tie = run([auto, couponPromo(2000)], { coupon: 'SAVE20' });
    expect(tie.applied?.promotionId).toBe('p1');
    expect(tie.couponOutcome).toBe('not_better');
  });
  it('reports invalid, disabled and not applicable coupons', () => {
    expect(run([couponPromo(1000)], { coupon: 'nope!' }).couponOutcome).toBe('invalid');
    expect(run([couponPromo(1000)], { coupon: 'OTHER1' }).couponOutcome).toBe('invalid');
    const off = promo({ ...couponPromo(1000), coupons: [{ ...coupon, status: 'disabled' }] });
    expect(run([off], { coupon: 'SAVE20' }).couponOutcome).toBe('invalid');
    const min = promo({ ...couponPromo(1000), minOrderMinor: 99999 });
    const r = run([min], { coupon: 'SAVE20' });
    expect(r.couponOutcome).toBe('not_applicable');
    expect(r.applied).toBeNull();
  });
  it('normalises codes like the DB constraint', () => {
    expect(normalizeCouponCode('  ab-c_1 ')).toBe('AB-C_1');
    expect(normalizeCouponCode('ab')).toBeNull();
    expect(normalizeCouponCode('a b c')).toBeNull();
  });
});

describe('properties', () => {
  const lineArb = fc.record({
    productId: fc.constantFrom('a', 'b', 'c'),
    categoryIds: fc.constantFrom<string[]>([], ['x']),
    unitPriceMinor: fc.integer({ min: 1, max: 1_000_000 }),
    quantity: fc.integer({ min: 1, max: 20 }),
  });
  const promoArb = fc.record({
    kind: fc.constantFrom(
      'order_percent',
      'order_fixed',
      'product_percent',
      'product_fixed',
      'free_delivery',
    ),
    value: fc.integer({ min: 1, max: 10000 }),
    min: fc.integer({ min: 0, max: 5000 }),
  });

  it('allocation sums to the total, never exceeds a weight, is deterministic', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 1_000_000 }), { minLength: 1, maxLength: 12 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (weights, frac) => {
          const sum = weights.reduce((a, b) => a + b, 0);
          const total = Math.floor(sum * frac);
          const a = allocateLargestRemainder(total, weights);
          expect(a).toEqual(allocateLargestRemainder(total, weights));
          expect(a.reduce((x, y) => x + y, 0)).toBe(sum === 0 ? 0 : total);
          a.forEach((v, i) => {
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(weights[i] as number);
          });
        },
      ),
    );
  });

  it('totals never negative, line sum equals order discount, discount within eligible', () => {
    fc.assert(
      fc.property(
        fc.array(lineArb, { minLength: 1, maxLength: 8 }),
        promoArb,
        fc.integer({ min: 0, max: 5000 }),
        (ls: PromotionLine[], p, delivery) => {
          const input = {
            lines: ls,
            deliveryMinor: delivery,
            now: NOW,
            promotions: [
              promo({
                kind: p.kind,
                value: p.kind === 'free_delivery' ? null : p.value,
                minOrderMinor: p.min,
                targets: { productIds: ['a'], categoryIds: ['x'] },
              }),
            ],
          };
          const r = evaluatePromotions(input);
          expect(evaluatePromotions(input)).toEqual(r);
          const subtotal = ls.reduce((a, l) => a + l.unitPriceMinor * l.quantity, 0);
          const lineSum = r.lineDiscountMinor.reduce((a, b) => a + b, 0);
          expect(lineSum).toBe(r.orderDiscountMinor);
          expect(r.orderDiscountMinor).toBeLessThanOrEqual(subtotal);
          expect(r.deliveryDiscountMinor).toBeLessThanOrEqual(delivery);
          expect(subtotal - r.orderDiscountMinor).toBeGreaterThanOrEqual(0);
          expect(delivery - r.deliveryDiscountMinor).toBeGreaterThanOrEqual(0);
          r.lineDiscountMinor.forEach((d, i) => {
            const l = ls[i] as PromotionLine;
            expect(d).toBeGreaterThanOrEqual(0);
            expect(d).toBeLessThanOrEqual(l.unitPriceMinor * l.quantity);
            if (p.kind.startsWith('product_') && d > 0) {
              expect(l.productId === 'a' || l.categoryIds.includes('x')).toBe(true);
            }
          });
        },
      ),
    );
  });
});
