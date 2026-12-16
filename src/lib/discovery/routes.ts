import 'server-only';
import {
  discoveryFlowCreateBody,
  discoveryFlowPatchBody,
  discoveryStepBody,
  discoveryStepOrderBody,
  discoveryStepParams,
  type DiscoveryFlowDto,
} from '@/contracts/discovery';
import { idParams } from '@/contracts/staff-admin';
import { etag, ifMatchVersion, requestMeta, staffOf } from '@/server/admin-api/common';
import type { Ctx } from '@/server/context';
import { defineRoute, json, type RouteDeps } from '@/server/http';
import {
  activateFlow,
  createFlow,
  createStep,
  deleteFlow,
  deleteStep,
  getFlow,
  listFlows,
  orderSteps,
  replaceStep,
  updateFlow,
  type WriteContext,
} from './service';

export interface AdminDiscoveryRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
}

const withFlow = (dto: DiscoveryFlowDto, status = 200) =>
  json(dto, { status, headers: { etag: etag(dto.version) } });

const writer = (ctx: Ctx, request: Request, clientIp: string | undefined): WriteContext => ({
  db: ctx.db,
  req: requestMeta(ctx, request, clientIp),
  actor: staffOf(ctx),
});

/**
 * HTTP adapters for the discovery flow admin (S3.5). The flow is the unit of concurrency: every
 * write below a flow needs `If-Match` with the flow version and answers with the whole flow.
 */
export function createAdminDiscoveryRoutes(options: AdminDiscoveryRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const base = '/api/v1/admin/discovery-flows';
  const staff = { auth: 'staff' as const, ...deps };
  const read = { ...staff, permission: 'catalog.read' as const };
  const write = { ...staff, permission: 'discovery.write' as const };

  const flowsList = defineRoute({
    ...read,
    route: base,
    handler: async ({ ctx }) => json({ items: await listFlows(ctx.db), nextCursor: null }),
  });

  const flowCreate = defineRoute({
    ...write,
    route: base,
    input: { body: discoveryFlowCreateBody },
    handler: async ({ ctx, request, body, clientIp }) => {
      const dto = await createFlow(writer(ctx, request, clientIp), body);
      return json(dto, {
        status: 201,
        headers: { etag: etag(dto.version), location: `${base}/${dto.id}` },
      });
    },
  });

  const flowGet = defineRoute({
    ...read,
    route: `${base}/{id}`,
    input: { params: idParams },
    handler: async ({ ctx, params }) => withFlow(await getFlow(ctx.db, params.id)),
  });

  const flowPatch = defineRoute({
    ...write,
    route: `${base}/{id}`,
    input: { params: idParams, body: discoveryFlowPatchBody },
    handler: async ({ ctx, request, params, body, clientIp }) =>
      withFlow(
        await updateFlow(writer(ctx, request, clientIp), params.id, ifMatchVersion(request), body),
      ),
  });

  const flowDelete = defineRoute({
    ...write,
    route: `${base}/{id}`,
    input: { params: idParams },
    handler: async ({ ctx, request, params, clientIp }) => {
      await deleteFlow(writer(ctx, request, clientIp), params.id, ifMatchVersion(request));
      return new Response(null, { status: 204 });
    },
  });

  const flowActivate = defineRoute({
    ...write,
    route: `${base}/{id}/activate`,
    input: { params: idParams },
    handler: async ({ ctx, request, params, clientIp }) =>
      withFlow(
        await activateFlow(writer(ctx, request, clientIp), params.id, ifMatchVersion(request)),
      ),
  });

  const stepCreate = defineRoute({
    ...write,
    route: `${base}/{id}/steps`,
    input: { params: idParams, body: discoveryStepBody },
    handler: async ({ ctx, request, params, body, clientIp }) =>
      withFlow(
        await createStep(writer(ctx, request, clientIp), params.id, ifMatchVersion(request), body),
        201,
      ),
  });

  const stepReplace = defineRoute({
    ...write,
    route: `${base}/{id}/steps/{stepId}`,
    input: { params: discoveryStepParams, body: discoveryStepBody },
    handler: async ({ ctx, request, params, body, clientIp }) =>
      withFlow(
        await replaceStep(
          writer(ctx, request, clientIp),
          params.id,
          ifMatchVersion(request),
          params.stepId,
          body,
        ),
      ),
  });

  const stepDelete = defineRoute({
    ...write,
    route: `${base}/{id}/steps/{stepId}`,
    input: { params: discoveryStepParams },
    handler: async ({ ctx, request, params, clientIp }) =>
      withFlow(
        await deleteStep(
          writer(ctx, request, clientIp),
          params.id,
          ifMatchVersion(request),
          params.stepId,
        ),
      ),
  });

  const stepsOrder = defineRoute({
    ...write,
    route: `${base}/{id}/steps/order`,
    input: { params: idParams, body: discoveryStepOrderBody },
    handler: async ({ ctx, request, params, body, clientIp }) =>
      withFlow(
        await orderSteps(writer(ctx, request, clientIp), params.id, ifMatchVersion(request), body),
      ),
  });

  return {
    flowsList,
    flowCreate,
    flowGet,
    flowPatch,
    flowDelete,
    flowActivate,
    stepCreate,
    stepReplace,
    stepDelete,
    stepsOrder,
  };
}
