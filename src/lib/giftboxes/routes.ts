import 'server-only';
import { emptyBody, idParams } from '@/contracts/staff-admin';
import {
  etag,
  ifMatchVersion,
  requestMeta,
  requirePublish,
  requirePublishStepUp,
  staffOf,
} from '@/server/admin-api/common';
import type { ProductTransition, PublishGate } from '@/server/catalog';
import { decodeSecretKey, getConfig } from '@/server/config';
import type { Ctx } from '@/server/context';
import { defineRoute, json, type RouteDeps } from '@/server/http';
import { AppError } from '@/server/shared';
import { giftBoxCreateBody, giftBoxListQuery, giftBoxPatchBody } from './contract';
import {
  createGiftBox,
  deleteGiftBox,
  getGiftBox,
  listGiftBoxes,
  transitionGiftBox,
  updateGiftBox,
} from './service';

export interface AdminGiftBoxRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

const notFound = () => new AppError('not-found', 'Not found.');

const gateOf = (ctx: Ctx): PublishGate => ({
  requirePublish: () => requirePublish(ctx),
  requireStepUp: () => requirePublishStepUp(ctx),
});

/**
 * HTTP adapters for curated gift boxes (backlog S4.2). Thin handlers: `catalog.read` /
 * `catalog.write`, lifecycle under `catalog.publish`, `If-Match` (product version) on every
 * mutation of an existing box.
 */
export function createAdminGiftBoxRoutes(options: AdminGiftBoxRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);
  const withEtag = (version: number): HeadersInit => ({ etag: etag(version) });

  const giftBoxesList = defineRoute({
    route: '/api/v1/admin/gift-boxes',
    auth: 'staff',
    permission: 'catalog.read',
    input: { query: giftBoxListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listGiftBoxes(ctx.db, cursorKey(), query)),
  });

  const giftBoxCreate = defineRoute({
    route: '/api/v1/admin/gift-boxes',
    auth: 'staff',
    permission: 'catalog.write',
    input: { body: giftBoxCreateBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const id = await createGiftBox(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        gateOf(ctx),
        body,
      );
      const box = await getGiftBox(ctx.db, id);
      if (!box) throw notFound();
      return json(box, {
        status: 201,
        headers: { ...withEtag(box.version), location: `/api/v1/admin/gift-boxes/${id}` },
      });
    },
  });

  const giftBoxGet = defineRoute({
    route: '/api/v1/admin/gift-boxes/{id}',
    auth: 'staff',
    permission: 'catalog.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const box = await getGiftBox(ctx.db, params.id);
      if (!box) throw notFound();
      return json(box, { headers: withEtag(box.version) });
    },
  });

  const giftBoxPatch = defineRoute({
    route: '/api/v1/admin/gift-boxes/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams, body: giftBoxPatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      await updateGiftBox(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        gateOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
      );
      const box = await getGiftBox(ctx.db, params.id);
      if (!box) throw notFound();
      return json(box, { headers: withEtag(box.version) });
    },
  });

  const giftBoxDelete = defineRoute({
    route: '/api/v1/admin/gift-boxes/{id}',
    auth: 'staff',
    permission: 'catalog.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await deleteGiftBox(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
      );
      return new Response(null, { status: 204 });
    },
  });

  async function transition(
    ctx: Ctx,
    request: Request,
    id: string,
    clientIp: string | undefined,
    action: ProductTransition,
  ): Promise<Response> {
    await transitionGiftBox(
      ctx.db,
      requestMeta(ctx, request, clientIp),
      staffOf(ctx),
      id,
      ifMatchVersion(request),
      action,
    );
    const box = await getGiftBox(ctx.db, id);
    if (!box) throw notFound();
    return json(box, { headers: withEtag(box.version) });
  }

  const giftBoxPublish = defineRoute({
    route: '/api/v1/admin/gift-boxes/{id}/publish',
    auth: 'staff',
    permission: 'catalog.publish',
    input: { params: idParams, body: emptyBody },
    ...deps,
    handler: ({ ctx, request, params, clientIp }) =>
      transition(ctx, request, params.id, clientIp, 'publish'),
  });

  const giftBoxUnpublish = defineRoute({
    route: '/api/v1/admin/gift-boxes/{id}/unpublish',
    auth: 'staff',
    permission: 'catalog.publish',
    input: { params: idParams, body: emptyBody },
    ...deps,
    handler: ({ ctx, request, params, clientIp }) =>
      transition(ctx, request, params.id, clientIp, 'unpublish'),
  });

  const giftBoxArchive = defineRoute({
    route: '/api/v1/admin/gift-boxes/{id}/archive',
    auth: 'staff',
    permission: 'catalog.publish',
    input: { params: idParams, body: emptyBody },
    ...deps,
    handler: ({ ctx, request, params, clientIp }) =>
      transition(ctx, request, params.id, clientIp, 'archive'),
  });

  return {
    giftBoxesList,
    giftBoxCreate,
    giftBoxGet,
    giftBoxPatch,
    giftBoxDelete,
    giftBoxPublish,
    giftBoxUnpublish,
    giftBoxArchive,
  };
}
