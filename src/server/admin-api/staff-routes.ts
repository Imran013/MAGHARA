import 'server-only';
import {
  auditListQuery,
  emptyBody,
  idParams,
  roleCreateBody,
  rolePatchBody,
  staffInviteBody,
  staffListQuery,
  staffPatchBody,
} from '@/contracts/staff-admin';
import { listAudit } from '../audit';
import { decodeSecretKey, getConfig } from '../config';
import type { Ctx } from '../context';
import { defineRoute, json, type RouteDeps } from '../http';
import { getMailer, type Mailer } from '../mail';
import { AppError } from '../shared';
import {
  createRole,
  deleteRole,
  disableStaff,
  enableStaff,
  getRole,
  getStaff,
  getStaffAuthConfig,
  inviteStaff,
  listPermissions,
  listRoles,
  listStaff,
  patchStaff,
  resendInvite,
  resetTwoFactor,
  revokeInvite,
  revokeStaffSessions,
  unlockStaff,
  updateRole,
  type ManageDeps,
} from '../staff';
import { etag, idempotencyKey, ifMatchVersion, requestMeta, staffOf } from './common';

export interface AdminStaffRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: outbound mail. Production uses the transport from validated config. */
  readonly mailer?: Mailer;
  /** Test seam: `CURSOR_SECRET` bytes. */
  readonly cursorKey?: Uint8Array;
  /** Test seam: `LOG_HMAC_KEY` bytes. */
  readonly hmacKey?: Uint8Array | undefined;
}

const notFound = () => new AppError('not-found', 'Not found.');

/**
 * HTTP adapters for staff management (api-contracts.md section 5.4): roles, staff users and
 * invitations, audit viewer. Thin: parse, call the staff/audit module, map the outcome. Every
 * route declares its permission (SEC-43); privilege-changing ones also declare `stepUp`.
 */
export function createAdminStaffRoutes(options: AdminStaffRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cursorKey = (): Uint8Array =>
    options.cursorKey ?? (decodeSecretKey(getConfig().CURSOR_SECRET) as Uint8Array);
  const manage = (): ManageDeps => ({
    mailer: options.mailer ?? getMailer(),
    adminOrigin: options.deps?.adminOrigin ?? getConfig().ADMIN_ORIGIN,
    cursorKey: cursorKey(),
    hmacKey: options.hmacKey ?? getStaffAuthConfig().hmacKey,
  });
  const withEtag = (version: number): HeadersInit => ({ etag: etag(version) });
  const warnMail = (ctx: Ctx, delivery: string | null) => {
    if (delivery === 'failed')
      ctx.logger.error({ event: 'staff.invite_mail_failed' }, 'invite mail failed');
  };

  // ---- Permissions and roles ---------------------------------------------------------------

  const permissions = defineRoute({
    route: '/api/v1/admin/permissions',
    auth: 'staff',
    permission: 'staff.read',
    ...deps,
    handler: () => json({ items: listPermissions() }),
  });

  const rolesList = defineRoute({
    route: '/api/v1/admin/roles',
    auth: 'staff',
    permission: 'staff.read',
    ...deps,
    handler: async ({ ctx }) => json({ items: await listRoles(ctx.db), nextCursor: null }),
  });

  const roleCreate = defineRoute({
    route: '/api/v1/admin/roles',
    auth: 'staff',
    permission: 'staff.manage',
    stepUp: true,
    input: { body: roleCreateBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const role = await createRole(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        body,
      );
      return json(role, {
        status: 201,
        headers: { ...withEtag(role.version), location: `/api/v1/admin/roles/${role.id}` },
      });
    },
  });

  const roleGet = defineRoute({
    route: '/api/v1/admin/roles/{id}',
    auth: 'staff',
    permission: 'staff.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const role = await getRole(ctx.db, params.id);
      if (!role) throw notFound();
      return json(role, { headers: withEtag(role.version) });
    },
  });

  const rolePatch = defineRoute({
    route: '/api/v1/admin/roles/{id}',
    auth: 'staff',
    permission: 'staff.manage',
    stepUp: true,
    input: { params: idParams, body: rolePatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const role = await updateRole(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
      );
      return json(role, { headers: withEtag(role.version) });
    },
  });

  const roleDelete = defineRoute({
    route: '/api/v1/admin/roles/{id}',
    auth: 'staff',
    permission: 'staff.manage',
    stepUp: true,
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await deleteRole(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
      );
      return new Response(null, { status: 204 });
    },
  });

  // ---- Staff users -------------------------------------------------------------------------

  const staffListRoute = defineRoute({
    route: '/api/v1/admin/staff',
    auth: 'staff',
    permission: 'staff.read',
    input: { query: staffListQuery },
    ...deps,
    handler: async ({ ctx, query }) => json(await listStaff(ctx.db, cursorKey(), query)),
  });

  const staffGet = defineRoute({
    route: '/api/v1/admin/staff/{id}',
    auth: 'staff',
    permission: 'staff.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const user = await getStaff(ctx.db, params.id);
      if (!user) throw notFound();
      return json(user, { headers: withEtag(user.version) });
    },
  });

  const staffPatchRoute = defineRoute({
    route: '/api/v1/admin/staff/{id}',
    auth: 'staff',
    permission: 'staff.manage',
    stepUp: true,
    input: { params: idParams, body: staffPatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) => {
      const user = await patchStaff(
        ctx.db,
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
        ifMatchVersion(request),
        body,
      );
      return json(user, { headers: withEtag(user.version) });
    },
  });

  const invite = defineRoute({
    route: '/api/v1/admin/staff/invitations',
    auth: 'staff',
    permission: 'staff.manage',
    stepUp: true,
    input: { body: staffInviteBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await inviteStaff(
        ctx.db,
        manage(),
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        { body, idempotencyKey: idempotencyKey(request) },
      );
      warnMail(ctx, result.delivery);
      return json(
        { user: result.user, delivery: result.delivery },
        {
          status: 201,
          headers: {
            ...withEtag(result.user.version),
            location: `/api/v1/admin/staff/${result.user.id}`,
            ...(result.replay ? { 'idempotent-replay': 'true' } : {}),
          },
        },
      );
    },
  });

  const inviteResend = defineRoute({
    route: '/api/v1/admin/staff/{id}/invitation/resend',
    auth: 'staff',
    permission: 'staff.manage',
    stepUp: true,
    input: { params: idParams, body: emptyBody },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      const result = await resendInvite(
        ctx.db,
        manage(),
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
      );
      warnMail(ctx, result.delivery);
      return json(result);
    },
  });

  const inviteRevoke = defineRoute({
    route: '/api/v1/admin/staff/{id}/invitation/revoke',
    auth: 'staff',
    permission: 'staff.manage',
    stepUp: true,
    input: { params: idParams, body: emptyBody },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await revokeInvite(
        ctx.db,
        manage(),
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
      );
      return new Response(null, { status: 204 });
    },
  });

  /** Shared shape of the account-state actions. */
  const action = (
    route: string,
    run: (a: {
      db: Ctx['db'];
      req: ReturnType<typeof requestMeta>;
      actor: ReturnType<typeof staffOf>;
      id: string;
    }) => Promise<unknown>,
    options: { stepUp: boolean; returns: 'user' | 'none' },
  ) =>
    defineRoute({
      route,
      auth: 'staff',
      permission: 'staff.manage',
      ...(options.stepUp ? { stepUp: true } : {}),
      input: { params: idParams, body: emptyBody },
      ...deps,
      handler: async ({ ctx, request, params, clientIp }) => {
        const out = await run({
          db: ctx.db,
          req: requestMeta(ctx, request, clientIp),
          actor: staffOf(ctx),
          id: params.id,
        });
        return options.returns === 'user' ? json(out) : new Response(null, { status: 204 });
      },
    });

  const disable = action('/api/v1/admin/staff/{id}/disable', disableStaff, {
    stepUp: true,
    returns: 'user',
  });
  const enable = action('/api/v1/admin/staff/{id}/enable', enableStaff, {
    stepUp: true,
    returns: 'user',
  });
  const unlock = action('/api/v1/admin/staff/{id}/unlock', unlockStaff, {
    stepUp: true,
    returns: 'none',
  });
  const reset2fa = action('/api/v1/admin/staff/{id}/reset-2fa', resetTwoFactor, {
    stepUp: true,
    returns: 'user',
  });
  // Protective, so no step-up: it only ever ends sessions.
  const sessionsRevoke = action('/api/v1/admin/staff/{id}/sessions/revoke', revokeStaffSessions, {
    stepUp: false,
    returns: 'none',
  });

  // ---- Audit viewer ------------------------------------------------------------------------

  const audit = defineRoute({
    route: '/api/v1/admin/audit-log',
    auth: 'staff',
    permission: 'audit.read',
    input: { query: auditListQuery },
    ...deps,
    handler: async ({ ctx, query }) =>
      json(
        await listAudit(ctx.db, cursorKey(), query, {
          includeCustomers: staffOf(ctx).permissions.has('customers.read'),
        }),
      ),
  });

  return {
    permissions,
    rolesList,
    roleCreate,
    roleGet,
    rolePatch,
    roleDelete,
    staffList: staffListRoute,
    staffGet,
    staffPatch: staffPatchRoute,
    invite,
    inviteResend,
    inviteRevoke,
    disable,
    enable,
    unlock,
    reset2fa,
    sessionsRevoke,
    audit,
  };
}
