import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { evaluateBox, type LineFacts, type PackagingFacts } from '@/lib/box-builder/rules';

const variant = (price: number, available: number) => ({
  priceMinor: price,
  variantActive: true,
  published: true,
  salesEnabled: true,
  boxEligible: true,
  available,
});

const packagingArb = fc.record<PackagingFacts>({
  priceMinor: fc.integer({ min: 0, max: 1_000_000 }),
  capacitySlots: fc.integer({ min: 1, max: 100 }),
  active: fc.constant(true),
  builderVisible: fc.constant(true),
  available: fc.integer({ min: 1, max: 50 }),
});

/** Distinct, fully stocked, valid-quantity lines. */
const linesArb = fc
  .array(
    fc.record({
      price: fc.integer({ min: 0, max: 1_000_000 }),
      quantity: fc.integer({ min: 1, max: 100 }),
    }),
    { maxLength: 30 },
  )
  .map((rows): LineFacts[] =>
    rows.map((r, i) => ({
      variantId: `v${i}`,
      quantity: r.quantity,
      variant: variant(r.price, 1000),
    })),
  );

describe('evaluateBox invariants', () => {
  it('total = packaging + sum(price x qty), always integers, never client-influenced', () => {
    fc.assert(
      fc.property(packagingArb, linesArb, (pkg, lines) => {
        const r = evaluateBox(pkg, lines, undefined);
        const sum = lines.reduce((s, l) => s + (l.variant?.priceMinor ?? 0) * l.quantity, 0);
        expect(r.priceMinor.items).toBe(sum);
        expect(r.priceMinor.packaging).toBe(pkg.priceMinor);
        expect(r.priceMinor.total).toBe(pkg.priceMinor + sum);
        expect(Number.isInteger(r.priceMinor.total)).toBe(true);
      }),
    );
  });

  it('valid iff non-empty and the quantities fit the capacity (everything else fine)', () => {
    fc.assert(
      fc.property(packagingArb, linesArb, (pkg, lines) => {
        const used = lines.reduce((s, l) => s + l.quantity, 0);
        const r = evaluateBox(pkg, lines, undefined);
        expect(r.valid).toBe(lines.length > 0 && used <= pkg.capacitySlots);
        expect(r.errors.some((e) => e.code === 'over-capacity')).toBe(used > pkg.capacitySlots);
        if (used > pkg.capacitySlots) {
          expect(r.errors).toContainEqual({
            path: '/items',
            code: 'over-capacity',
            capacity: pkg.capacitySlots,
            used,
          });
        }
      }),
    );
  });

  it('stock: a line is flagged exactly when quantity exceeds available', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100 }),
        fc.integer({ min: 0, max: 120 }),
        (quantity, available) => {
          const pkg: PackagingFacts = {
            priceMinor: 0,
            capacitySlots: 100,
            active: true,
            builderVisible: true,
            available: 1,
          };
          const r = evaluateBox(
            pkg,
            [{ variantId: 'v', quantity, variant: variant(1, available) }],
            undefined,
          );
          expect(r.valid).toBe(quantity <= available);
        },
      ),
    );
  });

  it('error paths always point inside the request and are unique per code', () => {
    fc.assert(
      fc.property(
        packagingArb,
        fc.array(fc.integer({ min: -5, max: 150 }), { maxLength: 12 }),
        fc.string({ maxLength: 300 }),
        (pkg, quantities, message) => {
          const lines = quantities.map((q, i) => ({
            variantId: `v${i % 3}`,
            quantity: q,
            variant: i % 4 === 0 ? null : variant(10, 5),
          }));
          const r = evaluateBox(pkg, lines, message);
          for (const e of r.errors) {
            expect(e.path).toMatch(
              /^\/(packagingId|items|giftMessage)(\/\d+\/(variantId|quantity))?$/,
            );
          }
          const keys = r.errors.map((e) => `${e.path}:${e.code}`);
          expect(new Set(keys).size).toBe(keys.length);
          expect(r.valid).toBe(r.errors.length === 0);
        },
      ),
    );
  });
});
