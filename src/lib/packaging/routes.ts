import 'server-only';
import { idParams } from '@/contracts/staff-admin';
import { etag, ifMatchVersion, requestMeta, staffOf } from '@/server/admin-api/common';
import { defineRoute, json, type RouteDeps } from '@/server/http';
import { AppError } from '@/server/shared';
import { packagingCreateBody, packagingListQuery, packagingPatchBody } from './contract';
import {
  createPackaging,
  deletePackaging,
  getPackaging,
  listPackaging,
  updatePackaging,
} from './service';

export interface AdminPackagingRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
}

/**
 * HTTP adapters for packaging options (backlog S4.1). Same conventions as the brand routes: thin
 * handlers, `catalog.read` / `catalog.write`, `If-Match` on PATCH and DELETE. Stock is adjusted
 * through the inventory adjustments endpoint using `stock.itemId`.
 */
export function createAdminPackagingRoutes(options: AdminPackagingRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const withEtag = (version: number): HeadersInit => ({ etag: etag(version) });

  const packagingList = defineRoute({
    route: '/api/v1/admin/packaging',
    auth: 'staff',
    permission: 'catalog.read',
    input: { query: packagingListQuery },
    ...deps,
    handler: async ({ ctx, query }) =>
      json({ items: await listPackaging(ctx.db, query), nextCursor: null }),
  });

  const packagingCreate = defineRoute({
    route: '/api/v1/admin/packaging',
    auth: 'staff',
    permission: 'catalog.write',
    input: { body: packagingCreateBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const dto = await createPackaging(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        body,
      );
      return json(dto, {
        status: 201,
        headers: { ...withEtag(dto.version), location: `/api/v1/admin/packaging/${dto.id}` },
      });
    },
  });

  const packagingGet = defineRoute({
    route: '/api/v1/admin/packaging/{id}',
    auth: 'staff',
    permission: 'catalog.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const dto = await getPackaging(ctx.db, params.id);
      if (!dto) throw new AppError('not-found', 'Not found.');
      return json(dto, { headers: withEtag(dto.version) });
    },
  });

  const packagingPatch = defineRoute({
    route: '/api/v1/admin/packaging/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams, body: packagingPatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const dto = await updatePackaging(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
      );
      return json(dto, { headers: withEtag(dto.version) });
    },
  });

  const packagingDelete = defineRoute({
    route: '/api/v1/admin/packaging/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await deletePackaging(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
      );
      return new Response(null, { status: 204 });
    },
  });

  return { packagingList, packagingCreate, packagingGet, packagingPatch, packagingDelete };
}
