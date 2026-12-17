// Request/response contracts for `/api/v1/admin/promotions/**` (S8.3). Safe for client code.
import { z } from 'zod';
import type { PublicMoney } from './catalog-public';

export const PROMOTION_KINDS = [
  'order_percent',
  'order_fixed',
  'product_percent',
  'product_fixed',
  'free_delivery',
] as const;
export type PromotionKind = (typeof PROMOTION_KINDS)[number];
export const PROMOTION_STATUSES = ['draft', 'active', 'archived'] as const;
export type PromotionStatus = (typeof PROMOTION_STATUSES)[number];
export const REDEMPTION_STATES = ['reserved', 'counted', 'released'] as const;

const version = z.int().min(1).max(2_147_483_647);
const instant = z.iso.datetime({ offset: true });
const limitCount = z.int().min(1).max(2_147_483_647);
const moneyMinor = z.int().min(0).max(2_147_483_647);

/** `value`: basis points (1..10000) for `*_percent`, qepik (> 0) for `*_fixed`, null for free delivery. */
export function valueProblem(kind: PromotionKind, value: number | null): string | null {
  if (kind === 'free_delivery') return value === null ? null : 'Must be null for free delivery.';
  if (value === null) return 'Required for this kind.';
  if (kind.endsWith('_percent')) {
    return value >= 1 && value <= 10000 ? null : 'Must be 1..10000 basis points.';
  }
  return value > 0 ? null : 'Must be greater than zero.';
}

export const adminPromotionListQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.int().min(1).max(200))
    .optional(),
  offset: z
    .string()
    .regex(/^\d{1,6}$/)
    .transform(Number)
    .optional(),
  q: z.string().trim().min(1).max(100).optional(),
  status: z.enum(PROMOTION_STATUSES).optional(),
});
export type AdminPromotionListQuery = z.output<typeof adminPromotionListQuery>;

export const adminPromotionCreateBody = z
  .strictObject({
    name: z.string().trim().min(1).max(120),
    kind: z.enum(PROMOTION_KINDS),
    value: z.int().nullable().default(null),
    minOrderMinor: moneyMinor.default(0),
    startsAt: instant,
    endsAt: instant.nullable().default(null),
    isAutomatic: z.boolean().default(false),
    usageLimitTotal: limitCount.nullable().default(null),
    usageLimitPerCustomer: limitCount.nullable().default(null),
  })
  .superRefine((b, ctx) => {
    const problem = valueProblem(b.kind, b.value);
    if (problem) ctx.addIssue({ code: 'custom', path: ['value'], message: problem });
    if (b.endsAt !== null && Date.parse(b.endsAt) <= Date.parse(b.startsAt)) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'Must be after startsAt.' });
    }
  });
export type AdminPromotionCreateBody = z.output<typeof adminPromotionCreateBody>;

/** Draft: any field. Active: name, endsAt, usage limits and status -> archived only. Archived: none. */
export const adminPromotionUpdateBody = z
  .strictObject({
    version,
    name: z.string().trim().min(1).max(120).optional(),
    kind: z.enum(PROMOTION_KINDS).optional(),
    value: z.int().nullable().optional(),
    minOrderMinor: moneyMinor.optional(),
    isAutomatic: z.boolean().optional(),
    endsAt: instant.nullable().optional(),
    usageLimitTotal: limitCount.nullable().optional(),
    usageLimitPerCustomer: limitCount.nullable().optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .refine((b) => Object.keys(b).length > 1, { message: 'Nothing to change.' });
export type AdminPromotionUpdateBody = z.output<typeof adminPromotionUpdateBody>;

export const adminPromotionScheduleBody = z.strictObject({
  version,
  startsAt: instant,
  endsAt: instant.nullable(),
});
export type AdminPromotionScheduleBody = z.output<typeof adminPromotionScheduleBody>;

export const adminPromotionTargetsBody = z.strictObject({
  version,
  productIds: z.array(z.uuid()).max(200),
  categoryIds: z.array(z.uuid()).max(200),
});
export type AdminPromotionTargetsBody = z.output<typeof adminPromotionTargetsBody>;

/** `code` omitted: the server generates one. Stored upper-cased. */
export const adminCouponCreateBody = z.strictObject({
  code: z.string().min(3).max(40).optional(),
  usageLimitTotal: limitCount.nullable().default(null),
  usageLimitPerCustomer: limitCount.nullable().default(null),
});
export type AdminCouponCreateBody = z.output<typeof adminCouponCreateBody>;

export const adminCouponDisableBody = z.strictObject({});

export interface AdminCouponView {
  readonly id: string;
  readonly code: string;
  readonly status: 'active' | 'disabled';
  readonly usageLimitTotal: number | null;
  readonly usageLimitPerCustomer: number | null;
  readonly createdAt: string;
}

export interface AdminPromotionListItem {
  readonly id: string;
  readonly name: string;
  readonly kind: PromotionKind;
  readonly status: PromotionStatus;
  readonly isAutomatic: boolean;
  readonly startsAt: string;
  readonly endsAt: string | null;
  readonly version: number;
}

export interface AdminPromotionView extends AdminPromotionListItem {
  readonly value: number | null;
  readonly minOrderMinor: number;
  readonly usageLimitTotal: number | null;
  readonly usageLimitPerCustomer: number | null;
  readonly productIds: readonly string[];
  readonly categoryIds: readonly string[];
  readonly coupons: readonly AdminCouponView[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AdminPromotionUsageView {
  readonly promotionId: string;
  readonly reserved: number;
  readonly counted: number;
  readonly released: number;
  /** Sum of order discounts for counted redemptions. */
  readonly discountCounted: PublicMoney;
  /** Sum of order discounts for reserved (not yet paid) redemptions. */
  readonly discountReserved: PublicMoney;
  /** Newest first, capped; carries no customer data. */
  readonly orders: readonly {
    readonly orderNumber: string;
    readonly placedAt: string;
    readonly state: (typeof REDEMPTION_STATES)[number];
    readonly couponCode: string | null;
    readonly discount: PublicMoney;
    readonly total: PublicMoney;
  }[];
  readonly ordersCapped: boolean;
}
