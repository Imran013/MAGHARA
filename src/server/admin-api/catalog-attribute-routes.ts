import 'server-only';
import {
  attributeCreateBody,
  attributePatchBody,
  optionCreateBody,
  optionOrderBody,
  optionParams,
  optionPatchBody,
} from '@/contracts/catalog-attributes';
import { idParams } from '@/contracts/staff-admin';
import {
  createAttribute,
  createOption,
  deleteAttribute,
  deleteOption,
  getAttribute,
  listAttributes,
  reorderOptions,
  updateAttribute,
  updateOption,
} from '../catalog';
import { defineRoute, json, type RouteDeps } from '../http';
import { AppError } from '../shared';
import { etag, ifMatchVersion, requestMeta, staffOf } from './common';

export interface AdminCatalogAttributeRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
}

const notFound = () => new AppError('not-found', 'Not found.');

/**
 * HTTP adapters for attributes and options (plan docs/architecture/m2-catalog-admin-plan.md
 * section 3.3). Option writes take the attribute's version in `If-Match` and answer with the
 * whole attribute (options included) and its new ETag.
 */
export function createAdminCatalogAttributeRoutes(options: AdminCatalogAttributeRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const withEtag = (version: number): HeadersInit => ({ etag: etag(version) });

  const attributesList = defineRoute({
    route: '/api/v1/admin/attributes',
    auth: 'staff',
    permission: 'catalog.read',
    ...deps,
    handler: async ({ ctx }) => json({ items: await listAttributes(ctx.db), nextCursor: null }),
  });

  const attributeCreate = defineRoute({
    route: '/api/v1/admin/attributes',
    auth: 'staff',
    permission: 'catalog.write',
    input: { body: attributeCreateBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const attribute = await createAttribute(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        body,
      );
      return json(attribute, {
        status: 201,
        headers: {
          ...withEtag(attribute.version),
          location: `/api/v1/admin/attributes/${attribute.id}`,
        },
      });
    },
  });

  const attributeGet = defineRoute({
    route: '/api/v1/admin/attributes/{id}',
    auth: 'staff',
    permission: 'catalog.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const attribute = await getAttribute(ctx.db, params.id);
      if (!attribute) throw notFound();
      return json(attribute, { headers: withEtag(attribute.version) });
    },
  });

  const attributePatch = defineRoute({
    route: '/api/v1/admin/attributes/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams, body: attributePatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const attribute = await updateAttribute(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
      );
      return json(attribute, { headers: withEtag(attribute.version) });
    },
  });

  const attributeDelete = defineRoute({
    route: '/api/v1/admin/attributes/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await deleteAttribute(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
      );
      return new Response(null, { status: 204 });
    },
  });

  const optionCreateRoute = defineRoute({
    route: '/api/v1/admin/attributes/{id}/options',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams, body: optionCreateBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const { attribute, optionId } = await createOption(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
      );
      return json(attribute, {
        status: 201,
        headers: {
          ...withEtag(attribute.version),
          location: `/api/v1/admin/attributes/${attribute.id}/options/${optionId}`,
        },
      });
    },
  });

  const optionPatch = defineRoute({
    route: '/api/v1/admin/attributes/{id}/options/{optionId}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: optionParams, body: optionPatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const attribute = await updateOption(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        params.optionId,
        ifMatchVersion(request),
        body,
      );
      return json(attribute, { headers: withEtag(attribute.version) });
    },
  });

  const optionDelete = defineRoute({
    route: '/api/v1/admin/attributes/{id}/options/{optionId}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: optionParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      const attribute = await deleteOption(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        params.optionId,
        ifMatchVersion(request),
      );
      return json(attribute, { headers: withEtag(attribute.version) });
    },
  });

  const optionsOrder = defineRoute({
    route: '/api/v1/admin/attributes/{id}/options/order',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams, body: optionOrderBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const attribute = await reorderOptions(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
      );
      return json(attribute, { headers: withEtag(attribute.version) });
    },
  });

  return {
    attributesList,
    attributeCreate,
    attributeGet,
    attributePatch,
    attributeDelete,
    optionCreate: optionCreateRoute,
    optionPatch,
    optionDelete,
    optionsOrder,
  };
}
