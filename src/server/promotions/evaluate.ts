import 'server-only';
import { normalizeCouponCode } from './coupon-code';

export type PromotionKind =
  'order_percent' | 'order_fixed' | 'product_percent' | 'product_fixed' | 'free_delivery';

export interface PromotionLine {
  productId: string;
  categoryIds: readonly string[];
  unitPriceMinor: number;
  quantity: number;
}

export interface PromotionCoupon {
  id: string;
  code: string;
  status: string;
}

export interface PromotionInput {
  id: string;
  name: string;
  kind: PromotionKind;
  /** Basis points for *_percent, qepik for *_fixed, null for free_delivery. */
  value: number | null;
  minOrderMinor: number;
  startsAt: Date;
  endsAt: Date | null;
  status: string;
  isAutomatic: boolean;
  targets: { productIds: readonly string[]; categoryIds: readonly string[] };
  /** Coupons that unlock this promotion. */
  coupons: readonly PromotionCoupon[];
}

export type CouponOutcome = 'none' | 'applied' | 'not_better' | 'not_applicable' | 'invalid';

export interface AppliedPromotion {
  promotionId: string;
  couponId: string | null;
  nameSnapshot: string;
  codeSnapshot: string | null;
  source: 'automatic' | 'coupon';
}

export interface PromotionResult {
  applied: AppliedPromotion | null;
  /** Same length and order as the input lines. */
  lineDiscountMinor: number[];
  orderDiscountMinor: number;
  deliveryDiscountMinor: number;
  couponOutcome: CouponOutcome;
}

export interface EvaluateInput {
  lines: readonly PromotionLine[];
  deliveryMinor: number;
  now: Date;
  promotions: readonly PromotionInput[];
  enteredCoupon?: string | undefined;
}

const lineTotal = (l: PromotionLine): number => l.unitPriceMinor * l.quantity;

/**
 * Splits `total` over `weights` proportionally with largest-remainder rounding. Ties on the
 * remainder go to the earlier index, so the result is deterministic and sums to `total`.
 * Requires total <= sum(weights), so no share can exceed its weight.
 */
export function allocateLargestRemainder(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const T = BigInt(total);
  const S = BigInt(sum);
  const shares = weights.map((w) => (T * BigInt(w)) / S);
  const rems = weights.map((w) => (T * BigInt(w)) % S);
  let left = Number(T - shares.reduce((a, b) => a + b, 0n));
  const order = weights
    .map((_, i) => i)
    .sort((a, b) => {
      const ra = rems[a] as bigint;
      const rb = rems[b] as bigint;
      if (ra === rb) return a - b;
      return ra > rb ? -1 : 1;
    });
  const out = shares.map(Number);
  for (const i of order) {
    if (left === 0) break;
    out[i] = (out[i] as number) + 1;
    left -= 1;
  }
  return out;
}

interface Priced {
  lineDiscountMinor: number[];
  orderDiscountMinor: number;
  deliveryDiscountMinor: number;
}

interface Candidate extends Priced {
  promotion: PromotionInput;
  couponId: string | null;
  code: string | null;
  source: 'automatic' | 'coupon';
}

const benefit = (c: Priced): number => c.orderDiscountMinor + c.deliveryDiscountMinor;

/** startsAt inclusive, endsAt exclusive; instants, so Asia/Baku is only a display concern. */
function inWindow(p: PromotionInput, now: Date): boolean {
  const t = now.getTime();
  return (
    p.status === 'active' && p.startsAt.getTime() <= t && (!p.endsAt || t < p.endsAt.getTime())
  );
}

function isEligibleLine(p: PromotionInput, l: PromotionLine): boolean {
  if (p.kind === 'order_percent' || p.kind === 'order_fixed') return true;
  return (
    p.targets.productIds.includes(l.productId) ||
    l.categoryIds.some((c) => p.targets.categoryIds.includes(c))
  );
}

function price(
  p: PromotionInput,
  lines: readonly PromotionLine[],
  deliveryMinor: number,
  now: Date,
): Priced | null {
  if (!inWindow(p, now)) return null;
  const subtotal = lines.reduce((a, l) => a + lineTotal(l), 0);
  if (subtotal < p.minOrderMinor) return null;

  if (p.kind === 'free_delivery') {
    if (deliveryMinor <= 0) return null;
    return {
      lineDiscountMinor: lines.map(() => 0),
      orderDiscountMinor: 0,
      deliveryDiscountMinor: deliveryMinor,
    };
  }
  if (p.value === null) return null;

  const weights = lines.map((l) => (isEligibleLine(p, l) ? lineTotal(l) : 0));
  const eligible = weights.reduce((a, b) => a + b, 0);
  if (eligible <= 0) return null;
  if (p.kind === 'product_fixed') {
    // Per unit, capped at the line total, so listing `price - value` equals the cart unit price.
    const perLine = lines.map((l, i) =>
      weights[i]! > 0 ? Math.min(p.value! * l.quantity, lineTotal(l)) : 0,
    );
    const total = perLine.reduce((a, b) => a + b, 0);
    if (total <= 0) return null;
    return { lineDiscountMinor: perLine, orderDiscountMinor: total, deliveryDiscountMinor: 0 };
  }
  const isPercent = p.kind === 'order_percent' || p.kind === 'product_percent';
  const raw = isPercent ? Number((BigInt(eligible) * BigInt(p.value)) / 10000n) : p.value;
  const discount = Math.min(raw, eligible);
  if (discount <= 0) return null;
  return {
    lineDiscountMinor: allocateLargestRemainder(discount, weights),
    orderDiscountMinor: discount,
    deliveryDiscountMinor: 0,
  };
}

/**
 * Q-11: one promotion per order. The best automatic promotion wins (ties by lowest id); an
 * entered coupon replaces it only when its benefit is strictly larger. Pure: usage limits are
 * enforced at reservation time. `product_fixed` applies per unit (capped at the line total); `order_fixed` once per order.
 */
export function evaluatePromotions(input: EvaluateInput): PromotionResult {
  const { lines, deliveryMinor, now, promotions } = input;

  let best: Candidate | null = null;
  for (const promotion of promotions) {
    if (!promotion.isAutomatic) continue;
    const priced = price(promotion, lines, deliveryMinor, now);
    if (!priced) continue;
    const cand: Candidate = {
      promotion,
      couponId: null,
      code: null,
      source: 'automatic',
      ...priced,
    };
    if (
      !best ||
      benefit(cand) > benefit(best) ||
      (benefit(cand) === benefit(best) && cand.promotion.id < best.promotion.id)
    ) {
      best = cand;
    }
  }

  let couponOutcome: CouponOutcome = 'none';
  if (input.enteredCoupon !== undefined && input.enteredCoupon.trim() !== '') {
    couponOutcome = 'invalid';
    const code = normalizeCouponCode(input.enteredCoupon);
    const match = code
      ? promotions
          .map((promotion) => ({
            promotion,
            coupon: promotion.coupons.find((c) => c.code === code && c.status === 'active'),
          }))
          .find((m) => m.coupon)
      : undefined;
    if (match?.coupon) {
      const priced = price(match.promotion, lines, deliveryMinor, now);
      if (!priced) {
        couponOutcome = 'not_applicable';
      } else {
        const cand: Candidate = {
          promotion: match.promotion,
          couponId: match.coupon.id,
          code: match.coupon.code,
          source: 'coupon',
          ...priced,
        };
        if (!best || benefit(cand) > benefit(best)) {
          best = cand;
          couponOutcome = 'applied';
        } else {
          couponOutcome = 'not_better';
        }
      }
    }
  }

  if (!best) {
    return {
      applied: null,
      lineDiscountMinor: lines.map(() => 0),
      orderDiscountMinor: 0,
      deliveryDiscountMinor: 0,
      couponOutcome,
    };
  }
  return {
    applied: {
      promotionId: best.promotion.id,
      couponId: best.couponId,
      nameSnapshot: best.promotion.name,
      codeSnapshot: best.code,
      source: best.source,
    },
    lineDiscountMinor: best.lineDiscountMinor,
    orderDiscountMinor: best.orderDiscountMinor,
    deliveryDiscountMinor: best.deliveryDiscountMinor,
    couponOutcome,
  };
}
