import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { add, allocate, formatMoney, money, multiply, percentage, subtract, sum } from './money';

describe('money', () => {
  it('rejects non-integer amounts', () => {
    expect(() => money(10.5)).toThrow(RangeError);
    expect(() => money(Number.NaN)).toThrow(RangeError);
  });

  it('never produces negative zero', () => {
    expect(Object.is(money(-0).amountMinor, 0)).toBe(true);
    expect(Object.is(multiply(money(-5), 0).amountMinor, 0)).toBe(true);
    expect(Object.is(subtract(money(5), money(5)).amountMinor, 0)).toBe(true);
    expect(Object.is(percentage(money(-1), 1).amountMinor, 0)).toBe(true);
    expect(formatMoney(multiply(money(-5), 0))).toBe(formatMoney(money(0)));
    expect(formatMoney(money(0))).not.toContain('-');
    expect(JSON.stringify(multiply(money(-5), 0))).toBe('{"amountMinor":0,"currency":"AZN"}');
  });

  it('adds, subtracts and multiplies exactly (no float drift)', () => {
    expect(add(money(10), money(20)).amountMinor).toBe(30);
    expect(subtract(money(10), money(20)).amountMinor).toBe(-10);
    expect(multiply(money(1999), 3).amountMinor).toBe(5997);
    expect(sum([money(1), money(2), money(3)]).amountMinor).toBe(6);
  });

  it('percentage rounds half-up', () => {
    expect(percentage(money(1005), 1000).amountMinor).toBe(101); // 100.5 -> 101
    expect(percentage(money(1004), 1000).amountMinor).toBe(100);
    expect(percentage(money(-1005), 1000).amountMinor).toBe(-101);
    expect(percentage(money(999), 10000).amountMinor).toBe(999);
  });

  it('allocates with largest remainder, ties to lowest index', () => {
    expect(allocate(money(100), [1, 1, 1]).map((m) => m.amountMinor)).toEqual([34, 33, 33]);
    expect(allocate(money(10), [0, 1]).map((m) => m.amountMinor)).toEqual([0, 10]);
    expect(allocate(money(-100), [1, 1, 1]).map((m) => m.amountMinor)).toEqual([-34, -33, -33]);
    expect(() => allocate(money(10), [0, 0])).toThrow(RangeError);
    expect(() => allocate(money(10), [])).toThrow(RangeError);
    expect(() => allocate(money(10), [-1, 2])).toThrow(RangeError);
  });

  it('formats AZN as "49,90 ₼" with grouping', () => {
    expect(formatMoney(money(4990))).toBe('49,90 ₼');
    expect(formatMoney(money(5))).toBe('0,05 ₼');
    expect(formatMoney(money(123450000))).toBe('1.234.500,00 ₼');
    expect(formatMoney(money(-250))).toBe('-2,50 ₼');
  });

  it('formats AZN for en as "₼49.90" with comma grouping', () => {
    expect(formatMoney(money(4990), 'en')).toBe('₼49.90');
    expect(formatMoney(money(5), 'en')).toBe('₼0.05');
    expect(formatMoney(money(123450000), 'en')).toBe('₼1,234,500.00');
    expect(formatMoney(money(-250), 'en')).toBe('-₼2.50');
    expect(formatMoney(multiply(money(-5), 0), 'en')).toBe('₼0.00');
  });

  it('az locale equals the default', () => {
    for (const a of [0, 5, 4990, -250, 123450000]) {
      expect(formatMoney(money(a), 'az')).toBe(formatMoney(money(a)));
    }
  });

  describe('properties', () => {
    const amount = fc.integer({ min: -1_000_000_000, max: 1_000_000_000 });
    const weights = fc
      .array(fc.integer({ min: 0, max: 10_000 }), { minLength: 1, maxLength: 20 })
      .filter((w) => w.some((x) => x > 0));

    it('allocation parts sum to the total exactly and are never negative-weighted', () => {
      fc.assert(
        fc.property(amount, weights, (total, w) => {
          const parts = allocate(money(total), w);
          expect(parts.reduce((s, p) => s + p.amountMinor, 0)).toBe(total);
          parts.forEach((p, i) => {
            if (w[i] === 0) expect(p.amountMinor).toBe(0);
          });
        }),
        { numRuns: 300 },
      );
    });

    it('allocation is within 1 qəpik of the exact proportional share', () => {
      fc.assert(
        fc.property(fc.integer({ min: 0, max: 1_000_000 }), weights, (total, w) => {
          const ws = w.reduce((a, b) => a + b, 0);
          allocate(money(total), w).forEach((p, i) => {
            expect(Math.abs(p.amountMinor - (total * (w[i] ?? 0)) / ws)).toBeLessThan(1);
          });
        }),
        { numRuns: 300 },
      );
    });

    it('percentage stays within 0.5 qəpik of the exact value', () => {
      fc.assert(
        fc.property(
          fc.integer({ min: 0, max: 1_000_000_000 }),
          fc.integer({ min: 0, max: 10_000 }),
          (a, bp) => {
            expect(
              Math.abs(percentage(money(a), bp).amountMinor - (a * bp) / 10000),
            ).toBeLessThanOrEqual(0.5);
          },
        ),
        { numRuns: 300 },
      );
    });
  });
});
