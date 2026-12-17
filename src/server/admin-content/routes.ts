import 'server-only';
import {
  adminBlockCreateBody,
  adminBlockPreviewQuery,
  adminBlockReorderBody,
  adminBlockUpdateBody,
  adminNavigationPutBody,
  adminPageCreateBody,
  adminPageListQuery,
  adminPageUpdateBody,
  adminSettingsPatchBody,
  adminVersionBody,
} from '@/contracts/content';
import { idParams } from '@/contracts/staff-admin';
import { nextInvalidate, type Invalidate } from '../content';
import type { Ctx } from '../context';
import { defineRoute, json, type RouteDeps } from '../http';
import { AppError } from '../shared';
import {
  createBlock,
  deleteBlock,
  getBlock,
  listBlocks,
  previewBlocks,
  reorderBlocks,
  updateBlock,
} from './blocks';
import type { ContentActor } from './common';
import { getNavigation, putNavigation } from './navigation';
import { createPage, deletePage, getPage, listPages, setPageStatus, updatePage } from './pages';
import { getSettings, patchSettings } from './settings';

export interface AdminContentRouteOptions {
  /** Test seam: route deps (clock, logger, db). */
  readonly deps?: RouteDeps;
  /** Test seam: cache-tag invalidation (default: Next `revalidateTag`). */
  readonly invalidate?: Invalidate;
}

const noContent = () => new Response(null, { status: 204 });

/**
 * HTTP adapter for staff content administration (M9, S9.1-S9.3). The seeded permissions have no
 * `content.read`: reads of pages, blocks and navigation need `content.write` too; settings use
 * `settings.read` / `settings.write` (PATCH needs a fresh step-up).
 */
export function createAdminContentRoutes(options: AdminContentRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const invalidate = options.invalidate ?? nextInvalidate;

  const actorOf = (ctx: Ctx, request: Request, ip: string | undefined): ContentActor => {
    if (!ctx.staff) throw new AppError('unauthenticated', 'Authentication required.');
    return {
      staffId: ctx.staff.userId,
      now: ctx.now(),
      invalidate,
      request: {
        requestId: ctx.requestId,
        ip,
        userAgent: request.headers.get('user-agent') ?? undefined,
      },
    };
  };

  // ---- Pages ----
  const pagesList = defineRoute({
    route: '/api/v1/admin/pages',
    auth: 'staff',
    permission: 'content.write',
    input: { query: adminPageListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listPages(ctx.db, query)),
  });
  const pageCreate = defineRoute({
    route: '/api/v1/admin/pages',
    auth: 'staff',
    permission: 'content.write',
    input: { body: adminPageCreateBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, body }) =>
      json(await createPage(ctx.db, actorOf(ctx, request, clientIp), body), { status: 201 }),
  });
  const pageGet = defineRoute({
    route: '/api/v1/admin/pages/{id}',
    auth: 'staff',
    permission: 'content.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => json(await getPage(ctx.db, params.id)),
  });
  const pagePatch = defineRoute({
    route: '/api/v1/admin/pages/{id}',
    auth: 'staff',
    permission: 'content.write',
    input: { params: idParams, body: adminPageUpdateBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(await updatePage(ctx.db, actorOf(ctx, request, clientIp), params.id, body)),
  });
  const pageDelete = defineRoute({
    route: '/api/v1/admin/pages/{id}',
    auth: 'staff',
    permission: 'content.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, request, clientIp, params }) => {
      await deletePage(ctx.db, actorOf(ctx, request, clientIp), params.id);
      return noContent();
    },
  });
  const pagePublish = defineRoute({
    route: '/api/v1/admin/pages/{id}/publish',
    auth: 'staff',
    permission: 'content.write',
    input: { params: idParams, body: adminVersionBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await setPageStatus(
          ctx.db,
          actorOf(ctx, request, clientIp),
          params.id,
          body.version,
          'published',
        ),
      ),
  });
  const pageUnpublish = defineRoute({
    route: '/api/v1/admin/pages/{id}/unpublish',
    auth: 'staff',
    permission: 'content.write',
    input: { params: idParams, body: adminVersionBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await setPageStatus(
          ctx.db,
          actorOf(ctx, request, clientIp),
          params.id,
          body.version,
          'draft',
        ),
      ),
  });

  // ---- Home blocks ----
  const blocksList = defineRoute({
    route: '/api/v1/admin/home-blocks',
    auth: 'staff',
    permission: 'content.write',
    ...deps,
    handler: async ({ ctx }) => json(await listBlocks(ctx.db)),
  });
  const blockCreate = defineRoute({
    route: '/api/v1/admin/home-blocks',
    auth: 'staff',
    permission: 'content.write',
    input: { body: adminBlockCreateBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, body }) =>
      json(await createBlock(ctx.db, actorOf(ctx, request, clientIp), body), { status: 201 }),
  });
  const blockGet = defineRoute({
    route: '/api/v1/admin/home-blocks/{id}',
    auth: 'staff',
    permission: 'content.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => json(await getBlock(ctx.db, params.id)),
  });
  const blockPatch = defineRoute({
    route: '/api/v1/admin/home-blocks/{id}',
    auth: 'staff',
    permission: 'content.write',
    input: { params: idParams, body: adminBlockUpdateBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(await updateBlock(ctx.db, actorOf(ctx, request, clientIp), params.id, body)),
  });
  const blockDelete = defineRoute({
    route: '/api/v1/admin/home-blocks/{id}',
    auth: 'staff',
    permission: 'content.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, request, clientIp, params }) => {
      await deleteBlock(ctx.db, actorOf(ctx, request, clientIp), params.id);
      return noContent();
    },
  });
  const blocksReorder = defineRoute({
    route: '/api/v1/admin/home-blocks/reorder',
    auth: 'staff',
    permission: 'content.write',
    input: { body: adminBlockReorderBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, body }) =>
      json(await reorderBlocks(ctx.db, actorOf(ctx, request, clientIp), body.ids)),
  });
  const blocksPreview = defineRoute({
    route: '/api/v1/admin/home-blocks/preview',
    auth: 'staff',
    permission: 'content.write',
    input: { query: adminBlockPreviewQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await previewBlocks(ctx.db, ctx.now(), query)),
  });

  // ---- Navigation ----
  const navigationGet = defineRoute({
    route: '/api/v1/admin/navigation',
    auth: 'staff',
    permission: 'content.write',
    ...deps,
    handler: async ({ ctx }) => json(await getNavigation(ctx.db)),
  });
  const navigationPut = defineRoute({
    route: '/api/v1/admin/navigation',
    auth: 'staff',
    permission: 'content.write',
    input: { body: adminNavigationPutBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, body }) =>
      json(await putNavigation(ctx.db, actorOf(ctx, request, clientIp), body)),
  });

  // ---- Settings ----
  const settingsGet = defineRoute({
    route: '/api/v1/admin/settings',
    auth: 'staff',
    permission: 'settings.read',
    ...deps,
    handler: async ({ ctx }) => json(await getSettings(ctx.db)),
  });
  const settingsPatch = defineRoute({
    route: '/api/v1/admin/settings',
    auth: 'staff',
    permission: 'settings.write',
    stepUp: true,
    input: { body: adminSettingsPatchBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, body }) =>
      json(await patchSettings(ctx.db, actorOf(ctx, request, clientIp), body)),
  });

  return {
    pagesList,
    pageCreate,
    pageGet,
    pagePatch,
    pageDelete,
    pagePublish,
    pageUnpublish,
    blocksList,
    blockCreate,
    blockGet,
    blockPatch,
    blockDelete,
    blocksReorder,
    blocksPreview,
    navigationGet,
    navigationPut,
    settingsGet,
    settingsPatch,
  };
}
