import 'server-only';
import { z } from 'zod';
import {
  adminCouponCreateBody,
  adminCouponDisableBody,
  adminPromotionCreateBody,
  adminPromotionListQuery,
  adminPromotionScheduleBody,
  adminPromotionTargetsBody,
  adminPromotionUpdateBody,
} from '@/contracts/admin-promotions';
import { idParams } from '@/contracts/staff-admin';
import type { Ctx } from '../context';
import { defineRoute, json, type RouteDeps } from '../http';
import { AppError } from '../shared';
import {
  createCoupon,
  createPromotion,
  disableCoupon,
  getPromotion,
  getPromotionUsage,
  listPromotions,
  schedulePromotion,
  setPromotionTargets,
  updatePromotion,
  type PromotionActor,
} from './service';

const couponParams = z.strictObject({ id: z.uuid(), couponId: z.uuid() });

function actorOf(ctx: Ctx, request: Request, ip: string | undefined): PromotionActor {
  if (!ctx.staff) throw new AppError('unauthenticated', 'Authentication required.');
  return {
    staffId: ctx.staff.userId,
    now: ctx.now(),
    request: {
      requestId: ctx.requestId,
      ip,
      userAgent: request.headers.get('user-agent') ?? undefined,
    },
  };
}

export interface AdminPromotionRouteOptions {
  /** Test seam: route deps (clock, logger, db). */
  readonly deps?: RouteDeps;
}

/** HTTP adapter for staff promotion administration (S8.3). */
export function createAdminPromotionRoutes(options: AdminPromotionRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};

  const list = defineRoute({
    route: '/api/v1/admin/promotions',
    auth: 'staff',
    permission: 'promotions.read',
    input: { query: adminPromotionListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listPromotions(ctx.db, query)),
  });

  const create = defineRoute({
    route: '/api/v1/admin/promotions',
    auth: 'staff',
    permission: 'promotions.write',
    input: { body: adminPromotionCreateBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, body }) =>
      json(await createPromotion(ctx.db, { ...actorOf(ctx, request, clientIp), body }), {
        status: 201,
      }),
  });

  const get = defineRoute({
    route: '/api/v1/admin/promotions/{id}',
    auth: 'staff',
    permission: 'promotions.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => json(await getPromotion(ctx.db, params.id)),
  });

  const update = defineRoute({
    route: '/api/v1/admin/promotions/{id}',
    auth: 'staff',
    permission: 'promotions.write',
    input: { params: idParams, body: adminPromotionUpdateBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await updatePromotion(ctx.db, {
          ...actorOf(ctx, request, clientIp),
          id: params.id,
          body,
        }),
      ),
  });

  const schedule = defineRoute({
    route: '/api/v1/admin/promotions/{id}/schedule',
    auth: 'staff',
    permission: 'promotions.write',
    input: { params: idParams, body: adminPromotionScheduleBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await schedulePromotion(ctx.db, {
          ...actorOf(ctx, request, clientIp),
          id: params.id,
          body,
        }),
      ),
  });

  const targets = defineRoute({
    route: '/api/v1/admin/promotions/{id}/targets',
    auth: 'staff',
    permission: 'promotions.write',
    input: { params: idParams, body: adminPromotionTargetsBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await setPromotionTargets(ctx.db, {
          ...actorOf(ctx, request, clientIp),
          id: params.id,
          body,
        }),
      ),
  });

  const couponCreate = defineRoute({
    route: '/api/v1/admin/promotions/{id}/coupons',
    auth: 'staff',
    permission: 'promotions.write',
    input: { params: idParams, body: adminCouponCreateBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await createCoupon(ctx.db, { ...actorOf(ctx, request, clientIp), id: params.id, body }),
        { status: 201 },
      ),
  });

  const couponDisable = defineRoute({
    route: '/api/v1/admin/promotions/{id}/coupons/{couponId}/disable',
    auth: 'staff',
    permission: 'promotions.write',
    input: { params: couponParams, body: adminCouponDisableBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params }) =>
      json(
        await disableCoupon(ctx.db, {
          ...actorOf(ctx, request, clientIp),
          id: params.id,
          couponId: params.couponId,
        }),
      ),
  });

  const usage = defineRoute({
    route: '/api/v1/admin/promotions/{id}/usage',
    auth: 'staff',
    permission: 'promotions.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => json(await getPromotionUsage(ctx.db, params.id)),
  });

  return { list, create, get, update, schedule, targets, couponCreate, couponDisable, usage };
}
