import 'server-only';
import { randomInt } from 'node:crypto';
import { and, desc, eq, ilike, inArray, sql } from 'drizzle-orm';
import {
  categories,
  coupons,
  orders,
  products,
  promotionRedemptions,
  promotionTargets,
  promotions,
} from '@/db/schema';
import {
  valueProblem,
  type AdminCouponCreateBody,
  type AdminCouponView,
  type AdminPromotionCreateBody,
  type AdminPromotionListItem,
  type AdminPromotionListQuery,
  type AdminPromotionScheduleBody,
  type AdminPromotionTargetsBody,
  type AdminPromotionUpdateBody,
  type AdminPromotionUsageView,
  type AdminPromotionView,
  type PromotionKind,
  type PromotionStatus,
} from '@/contracts/admin-promotions';
import { writeAudit, type AuditRequestMeta } from '../audit';
import { azn } from '../catalog-public';
import type { Db } from '../context';
import { normalizeCouponCode } from '../promotions';
import { AppError } from '../shared';

const USAGE_ORDERS_CAP = 100;

export interface PromotionActor {
  readonly staffId: string;
  readonly now: Date;
  readonly request: AuditRequestMeta;
}

type PromotionRow = typeof promotions.$inferSelect;

const invalid = (pointer: string, message: string) =>
  new AppError('validation', 'Request validation failed.', [{ pointer, code: 'invalid', message }]);
const stateError = (detail: string) => new AppError('invalid-state-transition', detail);
const notFound = () => new AppError('not-found', 'Not found.');

function isViolation(error: unknown, code: string): boolean {
  const e = error as { code?: string; cause?: { code?: string } };
  return e?.code === code || e?.cause?.code === code;
}

const listItem = (p: PromotionRow): AdminPromotionListItem => ({
  id: p.id,
  name: p.name,
  kind: p.kind as PromotionKind,
  status: p.status as PromotionStatus,
  isAutomatic: p.isAutomatic,
  startsAt: p.startsAt.toISOString(),
  endsAt: p.endsAt?.toISOString() ?? null,
  version: p.version,
});

const couponView = (c: typeof coupons.$inferSelect): AdminCouponView => ({
  id: c.id,
  code: c.code,
  status: c.status as 'active' | 'disabled',
  usageLimitTotal: c.usageLimitTotal,
  usageLimitPerCustomer: c.usageLimitPerCustomer,
  createdAt: c.createdAt.toISOString(),
});

export async function listPromotions(
  db: Db,
  query: AdminPromotionListQuery,
): Promise<{ items: AdminPromotionListItem[]; limit: number; offset: number; hasMore: boolean }> {
  const limit = query.limit ?? 50;
  const offset = query.offset ?? 0;
  const like = query.q === undefined ? undefined : `%${query.q.replace(/[\\%_]/g, '\\$&')}%`;
  const rows = await db
    .select()
    .from(promotions)
    .where(
      and(
        query.status === undefined ? undefined : eq(promotions.status, query.status),
        like === undefined ? undefined : ilike(promotions.name, like),
      ),
    )
    .orderBy(desc(promotions.createdAt), desc(promotions.id))
    .limit(limit + 1)
    .offset(offset);
  return { items: rows.slice(0, limit).map(listItem), limit, offset, hasMore: rows.length > limit };
}

async function view(db: Db, p: PromotionRow): Promise<AdminPromotionView> {
  const [targets, cs] = await Promise.all([
    db.select().from(promotionTargets).where(eq(promotionTargets.promotionId, p.id)),
    db.select().from(coupons).where(eq(coupons.promotionId, p.id)).orderBy(coupons.createdAt),
  ]);
  return {
    ...listItem(p),
    value: p.value,
    minOrderMinor: p.minOrderMinor,
    usageLimitTotal: p.usageLimitTotal,
    usageLimitPerCustomer: p.usageLimitPerCustomer,
    productIds: targets.flatMap((t) => (t.productId ? [t.productId] : [])),
    categoryIds: targets.flatMap((t) => (t.categoryId ? [t.categoryId] : [])),
    coupons: cs.map(couponView),
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export async function getPromotion(db: Db, id: string): Promise<AdminPromotionView> {
  const [row] = await db.select().from(promotions).where(eq(promotions.id, id));
  if (!row) throw notFound();
  return view(db, row);
}

async function lock(tx: Db, id: string, version?: number): Promise<PromotionRow> {
  const [row] = await tx.select().from(promotions).where(eq(promotions.id, id)).for('update');
  if (!row) throw notFound();
  if (version !== undefined && row.version !== version) {
    throw new AppError('version-mismatch', 'The promotion changed; reload and retry.');
  }
  return row;
}

const snapshot = (p: PromotionRow) => ({
  name: p.name,
  kind: p.kind,
  value: p.value,
  status: p.status,
  startsAt: p.startsAt.toISOString(),
  endsAt: p.endsAt?.toISOString() ?? null,
  usageLimitTotal: p.usageLimitTotal,
  usageLimitPerCustomer: p.usageLimitPerCustomer,
  version: p.version,
});

function assertShape(p: {
  kind: PromotionKind;
  value: number | null;
  startsAt: Date;
  endsAt: Date | null;
}) {
  const problem = valueProblem(p.kind, p.value);
  if (problem) throw invalid('/value', problem);
  if (p.endsAt !== null && p.endsAt.getTime() <= p.startsAt.getTime()) {
    throw invalid('/endsAt', 'Must be after startsAt.');
  }
}

export async function createPromotion(
  db: Db,
  input: PromotionActor & { body: AdminPromotionCreateBody },
): Promise<AdminPromotionView> {
  const { body, staffId, now } = input;
  const startsAt = new Date(body.startsAt);
  const endsAt = body.endsAt === null ? null : new Date(body.endsAt);
  assertShape({ kind: body.kind, value: body.value, startsAt, endsAt });
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(promotions)
      .values({
        name: body.name,
        kind: body.kind,
        value: body.value,
        minOrderMinor: body.minOrderMinor,
        startsAt,
        endsAt,
        isAutomatic: body.isAutomatic,
        usageLimitTotal: body.usageLimitTotal,
        usageLimitPerCustomer: body.usageLimitPerCustomer,
        createdByStaffId: staffId,
        updatedByStaffId: staffId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!row) throw new Error('promotion insert returned no row');
    await writeAudit(tx, {
      actor: { type: 'staff', id: staffId },
      permission: 'promotions.write',
      action: 'promotion.create',
      entityType: 'promotion',
      entityId: row.id,
      after: snapshot(row),
      request: input.request,
    });
    return view(tx, row);
  });
}

export async function updatePromotion(
  db: Db,
  input: PromotionActor & { id: string; body: AdminPromotionUpdateBody },
): Promise<AdminPromotionView> {
  const { id, body, staffId, now } = input;
  return db.transaction(async (tx) => {
    const cur = await lock(tx, id, body.version);
    if (cur.status === 'archived') throw stateError('An archived promotion cannot be edited.');
    if (cur.status === 'active') {
      const locked = ['kind', 'value', 'minOrderMinor', 'isAutomatic'] as const;
      const touched = locked.filter((k) => body[k] !== undefined);
      if (touched.length > 0) {
        throw stateError(`An active promotion cannot change: ${touched.join(', ')}.`);
      }
      if (body.status === 'active') throw stateError('The promotion is already active.');
    }
    const kind = (body.kind ?? cur.kind) as PromotionKind;
    const value = body.value === undefined ? cur.value : body.value;
    const endsAt =
      body.endsAt === undefined ? cur.endsAt : body.endsAt === null ? null : new Date(body.endsAt);
    assertShape({ kind, value, startsAt: cur.startsAt, endsAt });
    if (body.status === 'active') {
      if (endsAt !== null && endsAt.getTime() <= now.getTime()) {
        throw invalid('/endsAt', 'An activated promotion must end in the future.');
      }
      if (kind.startsWith('product_')) {
        const [t] = await tx
          .select({ n: sql<number>`count(*)::int` })
          .from(promotionTargets)
          .where(eq(promotionTargets.promotionId, id));
        if (!t || t.n === 0) throw stateError('Add at least one product or category target first.');
      }
    }
    if (kind !== cur.kind && cur.kind.startsWith('product_') && !kind.startsWith('product_')) {
      await tx.delete(promotionTargets).where(eq(promotionTargets.promotionId, id));
    }
    const [row] = await tx
      .update(promotions)
      .set({
        ...(body.name === undefined ? {} : { name: body.name }),
        kind,
        value,
        ...(body.minOrderMinor === undefined ? {} : { minOrderMinor: body.minOrderMinor }),
        ...(body.isAutomatic === undefined ? {} : { isAutomatic: body.isAutomatic }),
        endsAt,
        ...(body.usageLimitTotal === undefined ? {} : { usageLimitTotal: body.usageLimitTotal }),
        ...(body.usageLimitPerCustomer === undefined
          ? {}
          : { usageLimitPerCustomer: body.usageLimitPerCustomer }),
        ...(body.status === undefined ? {} : { status: body.status }),
        version: cur.version + 1,
        updatedByStaffId: staffId,
        updatedAt: now,
      })
      .where(eq(promotions.id, id))
      .returning();
    if (!row) throw notFound();
    await writeAudit(tx, {
      actor: { type: 'staff', id: staffId },
      permission: 'promotions.write',
      action: body.status === 'archived' ? 'promotion.archive' : 'promotion.update',
      entityType: 'promotion',
      entityId: id,
      before: snapshot(cur),
      after: snapshot(row),
      request: input.request,
    });
    return view(tx, row);
  });
}

export async function schedulePromotion(
  db: Db,
  input: PromotionActor & { id: string; body: AdminPromotionScheduleBody },
): Promise<AdminPromotionView> {
  const { id, body, staffId, now } = input;
  const startsAt = new Date(body.startsAt);
  const endsAt = body.endsAt === null ? null : new Date(body.endsAt);
  return db.transaction(async (tx) => {
    const cur = await lock(tx, id, body.version);
    if (cur.status === 'archived') throw stateError('An archived promotion cannot be edited.');
    if (cur.status === 'active' && startsAt.getTime() !== cur.startsAt.getTime()) {
      throw stateError('The start of an active promotion cannot change.');
    }
    assertShape({ kind: cur.kind as PromotionKind, value: cur.value, startsAt, endsAt });
    const [row] = await tx
      .update(promotions)
      .set({
        startsAt,
        endsAt,
        version: cur.version + 1,
        updatedByStaffId: staffId,
        updatedAt: now,
      })
      .where(eq(promotions.id, id))
      .returning();
    if (!row) throw notFound();
    await writeAudit(tx, {
      actor: { type: 'staff', id: staffId },
      permission: 'promotions.write',
      action: 'promotion.schedule',
      entityType: 'promotion',
      entityId: id,
      before: snapshot(cur),
      after: snapshot(row),
      request: input.request,
    });
    return view(tx, row);
  });
}

export async function setPromotionTargets(
  db: Db,
  input: PromotionActor & { id: string; body: AdminPromotionTargetsBody },
): Promise<AdminPromotionView> {
  const { id, body, staffId, now } = input;
  const productIds = [...new Set(body.productIds)];
  const categoryIds = [...new Set(body.categoryIds)];
  return db.transaction(async (tx) => {
    const cur = await lock(tx, id, body.version);
    if (cur.status !== 'draft') throw stateError('Targets can only change on a draft promotion.');
    if (!cur.kind.startsWith('product_')) {
      throw stateError('Only product-scoped promotions have targets.');
    }
    if (productIds.length + categoryIds.length === 0) {
      throw invalid('/productIds', 'Add at least one product or category.');
    }
    if (productIds.length > 0) {
      const found = await tx
        .select({ id: products.id })
        .from(products)
        .where(inArray(products.id, productIds));
      if (found.length !== productIds.length) throw invalid('/productIds', 'Unknown product.');
    }
    if (categoryIds.length > 0) {
      const found = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(inArray(categories.id, categoryIds));
      if (found.length !== categoryIds.length) throw invalid('/categoryIds', 'Unknown category.');
    }
    await tx.delete(promotionTargets).where(eq(promotionTargets.promotionId, id));
    await tx
      .insert(promotionTargets)
      .values([
        ...productIds.map((productId) => ({ promotionId: id, productId })),
        ...categoryIds.map((categoryId) => ({ promotionId: id, categoryId })),
      ]);
    const [row] = await tx
      .update(promotions)
      .set({ version: cur.version + 1, updatedByStaffId: staffId, updatedAt: now })
      .where(eq(promotions.id, id))
      .returning();
    if (!row) throw notFound();
    await writeAudit(tx, {
      actor: { type: 'staff', id: staffId },
      permission: 'promotions.write',
      action: 'promotion.targets.set',
      entityType: 'promotion',
      entityId: id,
      metadata: { productCount: productIds.length, categoryCount: categoryIds.length },
      request: input.request,
    });
    return view(tx, row);
  });
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function generateCode(): string {
  let out = '';
  for (let i = 0; i < 10; i += 1) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

export async function createCoupon(
  db: Db,
  input: PromotionActor & { id: string; body: AdminCouponCreateBody },
): Promise<AdminCouponView> {
  const { id, body, staffId, now } = input;
  let code: string;
  if (body.code === undefined) {
    code = generateCode();
  } else {
    const normalised = normalizeCouponCode(body.code);
    if (normalised === null) throw invalid('/code', 'Use 3-40 letters, digits, "_" or "-".');
    code = normalised;
  }
  try {
    return await db.transaction(async (tx) => {
      const cur = await lock(tx, id);
      if (cur.status === 'archived') throw stateError('An archived promotion takes no coupons.');
      const [row] = await tx
        .insert(coupons)
        .values({
          promotionId: id,
          code,
          usageLimitTotal: body.usageLimitTotal,
          usageLimitPerCustomer: body.usageLimitPerCustomer,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!row) throw new Error('coupon insert returned no row');
      await writeAudit(tx, {
        actor: { type: 'staff', id: staffId },
        permission: 'promotions.write',
        action: 'coupon.create',
        entityType: 'coupon',
        entityId: row.id,
        // The code is a marketing-sensitive value: audit keeps its length and the owner only.
        after: { promotionId: id, status: row.status, codeLength: code.length },
        request: input.request,
      });
      return couponView(row);
    });
  } catch (error) {
    if (isViolation(error, '23505')) {
      throw new AppError('conflict', 'This coupon code already exists.', [
        { pointer: '/code', code: 'duplicate', message: 'Already in use.' },
      ]);
    }
    throw error;
  }
}

export async function disableCoupon(
  db: Db,
  input: PromotionActor & { id: string; couponId: string },
): Promise<AdminCouponView> {
  const { id, couponId, staffId, now } = input;
  return db.transaction(async (tx) => {
    await lock(tx, id);
    const [cur] = await tx
      .select()
      .from(coupons)
      .where(and(eq(coupons.id, couponId), eq(coupons.promotionId, id)))
      .for('update');
    if (!cur) throw notFound();
    if (cur.status === 'disabled') return couponView(cur);
    const [row] = await tx
      .update(coupons)
      .set({ status: 'disabled', version: cur.version + 1, updatedAt: now })
      .where(eq(coupons.id, couponId))
      .returning();
    if (!row) throw notFound();
    await writeAudit(tx, {
      actor: { type: 'staff', id: staffId },
      permission: 'promotions.write',
      action: 'coupon.disable',
      entityType: 'coupon',
      entityId: couponId,
      before: { promotionId: id, status: 'active' },
      after: { promotionId: id, status: 'disabled' },
      request: input.request,
    });
    return couponView(row);
  });
}

/** Real counts from `promotion_redemptions` joined to orders. No customer data leaves here. */
export async function getPromotionUsage(db: Db, id: string): Promise<AdminPromotionUsageView> {
  const [p] = await db.select({ id: promotions.id }).from(promotions).where(eq(promotions.id, id));
  if (!p) throw notFound();
  const state = promotionRedemptions.state;
  const [agg] = await db
    .select({
      reserved: sql<number>`count(*) FILTER (WHERE ${state} = 'reserved')::int`,
      counted: sql<number>`count(*) FILTER (WHERE ${state} = 'counted')::int`,
      released: sql<number>`count(*) FILTER (WHERE ${state} = 'released')::int`,
      discountCounted: sql<number>`coalesce(sum(${orders.discountMinor}) FILTER (WHERE ${state} = 'counted'), 0)::int`,
      discountReserved: sql<number>`coalesce(sum(${orders.discountMinor}) FILTER (WHERE ${state} = 'reserved'), 0)::int`,
    })
    .from(promotionRedemptions)
    .innerJoin(orders, eq(orders.id, promotionRedemptions.orderId))
    .where(eq(promotionRedemptions.promotionId, id));
  const rows = await db
    .select({
      number: orders.number,
      placedAt: orders.placedAt,
      state,
      code: coupons.code,
      discount: orders.discountMinor,
      total: orders.totalMinor,
    })
    .from(promotionRedemptions)
    .innerJoin(orders, eq(orders.id, promotionRedemptions.orderId))
    .leftJoin(coupons, eq(coupons.id, promotionRedemptions.couponId))
    .where(eq(promotionRedemptions.promotionId, id))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(USAGE_ORDERS_CAP + 1);
  return {
    promotionId: id,
    reserved: agg?.reserved ?? 0,
    counted: agg?.counted ?? 0,
    released: agg?.released ?? 0,
    discountCounted: azn(agg?.discountCounted ?? 0),
    discountReserved: azn(agg?.discountReserved ?? 0),
    orders: rows.slice(0, USAGE_ORDERS_CAP).map((r) => ({
      orderNumber: r.number,
      placedAt: r.placedAt.toISOString(),
      state: r.state as 'reserved' | 'counted' | 'released',
      couponCode: r.code,
      discount: azn(r.discount),
      total: azn(r.total),
    })),
    ordersCapped: rows.length > USAGE_ORDERS_CAP,
  };
}
