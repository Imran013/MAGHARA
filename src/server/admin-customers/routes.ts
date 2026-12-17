import 'server-only';
import {
  adminCustomerDisableBody,
  adminCustomerErasureBody,
  adminCustomerExportQuery,
  adminCustomerListQuery,
} from '@/contracts/admin-customers';
import { idParams } from '@/contracts/staff-admin';
import { decodeSecretKey, getConfig } from '../config';
import type { Ctx } from '../context';
import { defineRoute, json, type RouteDeps } from '../http';
import { AppError } from '../shared';
import { disableCustomer, requestAnalyticsErasure } from './actions';
import { exportCustomers, formatCustomerExport } from './export';
import { getAdminCustomer, listAdminCustomers } from './read';

function staffOf(ctx: Ctx) {
  if (!ctx.staff) throw new AppError('unauthenticated', 'Authentication required.');
  return ctx.staff;
}

function requestMeta(ctx: Ctx, request: Request, ip: string | undefined) {
  return {
    requestId: ctx.requestId,
    ip,
    userAgent: request.headers.get('user-agent') ?? undefined,
  };
}

export interface AdminCustomerRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
}

/** HTTP adapter for staff customer administration (S7.6, ADR-021). */
export function createAdminCustomerRoutes(options: AdminCustomerRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);

  const list = defineRoute({
    route: '/api/v1/admin/customers',
    auth: 'staff',
    permission: 'customers.read',
    input: { query: adminCustomerListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listAdminCustomers(ctx.db, cursorKey(), query)),
  });

  const get = defineRoute({
    route: '/api/v1/admin/customers/{id}',
    auth: 'staff',
    permission: 'customers.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => json(await getAdminCustomer(ctx.db, params.id)),
  });

  const disable = defineRoute({
    route: '/api/v1/admin/customers/{id}/disable',
    auth: 'staff',
    permission: 'customers.write',
    input: { params: idParams, body: adminCustomerDisableBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await disableCustomer(ctx.db, {
          customerId: params.id,
          body,
          staffId: staffOf(ctx).userId,
          now: ctx.now(),
          request: requestMeta(ctx, request, clientIp),
        }),
      ),
  });

  const analyticsErasure = defineRoute({
    route: '/api/v1/admin/customers/{id}/analytics-erasure',
    auth: 'staff',
    permission: 'customers.write',
    input: { params: idParams, body: adminCustomerErasureBody },
    ...deps,
    handler: async ({ ctx, request, clientIp, params, body }) =>
      json(
        await requestAnalyticsErasure(ctx.db, {
          customerId: params.id,
          body,
          staffId: staffOf(ctx).userId,
          now: ctx.now(),
          request: requestMeta(ctx, request, clientIp),
        }),
        { status: 202 },
      ),
  });

  const exportAll = defineRoute({
    route: '/api/v1/admin/customers/export',
    auth: 'staff',
    permission: 'customers.export',
    stepUp: true,
    input: { query: adminCustomerExportQuery },
    ...deps,
    handler: async ({ ctx, request, clientIp, query }) => {
      const format = query.format ?? 'json';
      const rows = await exportCustomers(ctx.db, {
        staffId: staffOf(ctx).userId,
        format,
        request: requestMeta(ctx, request, clientIp),
      });
      const file = formatCustomerExport(rows, format);
      return new Response(file.body, {
        status: 200,
        headers: {
          'content-type': file.contentType,
          'content-disposition': `attachment; filename="${file.filename}"`,
          'cache-control': 'no-store',
        },
      });
    },
  });

  return { list, get, disable, analyticsErasure, export: exportAll };
}
