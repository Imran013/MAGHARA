import 'server-only';
import {
  methodCreateBody,
  methodPatchBody,
  pickupPointCreateBody,
  pickupPointPatchBody,
  rateCreateBody,
  ratePatchBody,
  zoneCreateBody,
  zonePatchBody,
} from '@/contracts/delivery';
import { idParams } from '@/contracts/staff-admin';
import type { Ctx } from '../context';
import {
  createMethod,
  createPickupPoint,
  createRate,
  createZone,
  deleteMethod,
  deletePickupPoint,
  deleteRate,
  deleteZone,
  getMethod,
  getPickupPoint,
  getRate,
  getZone,
  listMethods,
  listPickupPoints,
  listRates,
  listZones,
  updateMethod,
  updatePickupPoint,
  updateRate,
  updateZone,
  type DeliveryWriter,
} from '../delivery';
import { defineRoute, json, type RouteDeps } from '../http';
import { etag, ifMatchVersion, requestMeta, staffOf } from './common';

export interface AdminDeliveryRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
}

const BASE = '/api/v1/admin/delivery';

const created = (item: { id: string; version?: number }, path: string) =>
  json(item, {
    status: 201,
    headers: {
      ...(item.version === undefined ? {} : { etag: etag(item.version) }),
      location: `${BASE}/${path}/${item.id}`,
    },
  });
const versioned = (item: { version: number }) =>
  json(item, { headers: { etag: etag(item.version) } });
const noContent = () => new Response(null, { status: 204 });

/** HTTP adapters for `/api/v1/admin/delivery/**` (S5.2). Pickup points carry no version/ETag. */
export function createAdminDeliveryRoutes(options: AdminDeliveryRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const writer = (ctx: Ctx, request: Request, ip: string | undefined): DeliveryWriter => ({
    meta: requestMeta(ctx, request, ip),
    staff: staffOf(ctx),
  });
  const read = { auth: 'staff', permission: 'delivery.read', ...deps } as const;
  const write = { auth: 'staff', permission: 'delivery.write', ...deps } as const;

  // ---- Zones ---------------------------------------------------------------------------------

  const zoneList = defineRoute({
    ...read,
    route: '/api/v1/admin/delivery/zones',
    handler: async ({ ctx }) => json({ items: await listZones(ctx.db), nextCursor: null }),
  });
  const zoneCreate = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/zones',
    input: { body: zoneCreateBody },
    handler: async ({ ctx, request, body, clientIp }) =>
      created(await createZone(ctx.db, writer(ctx, request, clientIp), body), 'zones'),
  });
  const zoneGet = defineRoute({
    ...read,
    route: '/api/v1/admin/delivery/zones/{id}',
    input: { params: idParams },
    handler: async ({ ctx, params }) => versioned(await getZone(ctx.db, params.id)),
  });
  const zonePatch = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/zones/{id}',
    input: { params: idParams, body: zonePatchBody },
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const w = writer(ctx, request, clientIp);
      const version = ifMatchVersion(request);
      return versioned(await updateZone(ctx.db, w, params.id, version, body));
    },
  });
  const zoneDelete = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/zones/{id}',
    input: { params: idParams },
    handler: async ({ ctx, request, params, clientIp }) => {
      const w = writer(ctx, request, clientIp);
      await deleteZone(ctx.db, w, params.id, ifMatchVersion(request));
      return noContent();
    },
  });

  // ---- Methods -------------------------------------------------------------------------------

  const methodList = defineRoute({
    ...read,
    route: '/api/v1/admin/delivery/methods',
    handler: async ({ ctx }) => json({ items: await listMethods(ctx.db), nextCursor: null }),
  });
  const methodCreate = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/methods',
    input: { body: methodCreateBody },
    handler: async ({ ctx, request, body, clientIp }) =>
      created(await createMethod(ctx.db, writer(ctx, request, clientIp), body), 'methods'),
  });
  const methodGet = defineRoute({
    ...read,
    route: '/api/v1/admin/delivery/methods/{id}',
    input: { params: idParams },
    handler: async ({ ctx, params }) => versioned(await getMethod(ctx.db, params.id)),
  });
  const methodPatch = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/methods/{id}',
    input: { params: idParams, body: methodPatchBody },
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const w = writer(ctx, request, clientIp);
      const version = ifMatchVersion(request);
      return versioned(await updateMethod(ctx.db, w, params.id, version, body));
    },
  });
  const methodDelete = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/methods/{id}',
    input: { params: idParams },
    handler: async ({ ctx, request, params, clientIp }) => {
      const w = writer(ctx, request, clientIp);
      await deleteMethod(ctx.db, w, params.id, ifMatchVersion(request));
      return noContent();
    },
  });

  // ---- Rates ---------------------------------------------------------------------------------

  const rateList = defineRoute({
    ...read,
    route: '/api/v1/admin/delivery/rates',
    handler: async ({ ctx }) => json({ items: await listRates(ctx.db), nextCursor: null }),
  });
  const rateCreate = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/rates',
    input: { body: rateCreateBody },
    handler: async ({ ctx, request, body, clientIp }) =>
      created(await createRate(ctx.db, writer(ctx, request, clientIp), body), 'rates'),
  });
  const rateGet = defineRoute({
    ...read,
    route: '/api/v1/admin/delivery/rates/{id}',
    input: { params: idParams },
    handler: async ({ ctx, params }) => versioned(await getRate(ctx.db, params.id)),
  });
  const ratePatch = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/rates/{id}',
    input: { params: idParams, body: ratePatchBody },
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const w = writer(ctx, request, clientIp);
      const version = ifMatchVersion(request);
      return versioned(await updateRate(ctx.db, w, params.id, version, body));
    },
  });
  const rateDelete = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/rates/{id}',
    input: { params: idParams },
    handler: async ({ ctx, request, params, clientIp }) => {
      const w = writer(ctx, request, clientIp);
      await deleteRate(ctx.db, w, params.id, ifMatchVersion(request));
      return noContent();
    },
  });

  // ---- Pickup points -------------------------------------------------------------------------

  const pickupPointList = defineRoute({
    ...read,
    route: '/api/v1/admin/delivery/pickup-points',
    handler: async ({ ctx }) => json({ items: await listPickupPoints(ctx.db), nextCursor: null }),
  });
  const pickupPointCreate = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/pickup-points',
    input: { body: pickupPointCreateBody },
    handler: async ({ ctx, request, body, clientIp }) => {
      const w = writer(ctx, request, clientIp);
      return created(await createPickupPoint(ctx.db, w, body), 'pickup-points');
    },
  });
  const pickupPointGet = defineRoute({
    ...read,
    route: '/api/v1/admin/delivery/pickup-points/{id}',
    input: { params: idParams },
    handler: async ({ ctx, params }) => json(await getPickupPoint(ctx.db, params.id)),
  });
  const pickupPointPatch = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/pickup-points/{id}',
    input: { params: idParams, body: pickupPointPatchBody },
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const w = writer(ctx, request, clientIp);
      return json(await updatePickupPoint(ctx.db, w, params.id, body));
    },
  });
  const pickupPointDelete = defineRoute({
    ...write,
    route: '/api/v1/admin/delivery/pickup-points/{id}',
    input: { params: idParams },
    handler: async ({ ctx, request, params, clientIp }) => {
      await deletePickupPoint(ctx.db, writer(ctx, request, clientIp), params.id);
      return noContent();
    },
  });

  return {
    zoneList,
    zoneCreate,
    zoneGet,
    zonePatch,
    zoneDelete,
    methodList,
    methodCreate,
    methodGet,
    methodPatch,
    methodDelete,
    rateList,
    rateCreate,
    rateGet,
    ratePatch,
    rateDelete,
    pickupPointList,
    pickupPointCreate,
    pickupPointGet,
    pickupPointPatch,
    pickupPointDelete,
  };
}
