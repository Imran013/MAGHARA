import 'server-only';
import {
  accountDeletionBody,
  addressCreateBody,
  addressParams,
  addressPatchBody,
  emailChangeBody,
  passwordChangeBody,
  profilePatchBody,
} from '@/contracts/account';
import { getConfig } from '../config';
import type { Ctx, CustomerPrincipal } from '../context';
import {
  changeCustomerPassword,
  createAddress,
  clearCustomerCookie,
  customerCookie,
  deleteAddress,
  deleteCustomerAccount,
  getProfile,
  listAddresses,
  requestEmailChange,
  updateAddress,
  updateProfile,
  type CustomerRequest,
  type MailDeps,
} from '../customer';
import { defineRoute, json, type RouteDeps } from '../http';
import { getMailer, type Mailer } from '../mail';
import { AppError } from '../shared';

export interface AccountRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: outbound mail. */
  readonly mailer?: Mailer;
}

function customerOf(ctx: Ctx): CustomerPrincipal {
  if (!ctx.customer) throw new AppError('unauthenticated', 'Authentication required.');
  return ctx.customer;
}

function meta(ctx: Ctx, request: Request, ip: string | undefined): CustomerRequest {
  return {
    now: ctx.now(),
    requestId: ctx.requestId,
    ip,
    userAgent: request.headers.get('user-agent') ?? undefined,
  };
}

/** HTTP adapters for `/api/v1/account/**` (api-contracts.md sections 5.2 and 5.9), `APP_ORIGIN`. */
export function createAccountRoutes(options: AccountRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const mailDeps = (ctx: Ctx): MailDeps => ({
    mailer: options.mailer ?? getMailer(),
    appOrigin: options.deps?.origin ?? getConfig().APP_ORIGIN,
    onBackgroundError: (errorType) =>
      ctx.logger.error(
        { event: 'customer.background_failed', errorType },
        'background step failed',
      ),
  });

  const profile = defineRoute({
    route: '/api/v1/account',
    auth: 'customer',
    ...deps,
    handler: async ({ ctx }) => json(await getProfile(ctx.db, customerOf(ctx).customerId)),
  });

  const profileUpdate = defineRoute({
    route: '/api/v1/account',
    auth: 'customer',
    input: { body: profilePatchBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const id = customerOf(ctx).customerId;
      return json(await updateProfile(ctx.db, meta(ctx, request, clientIp), id, body));
    },
  });

  const password = defineRoute({
    route: '/api/v1/account/password',
    auth: 'customer',
    input: { body: passwordChangeBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await changeCustomerPassword(
        ctx.db,
        meta(ctx, request, clientIp),
        mailDeps(ctx),
        customerOf(ctx),
        body,
      );
      if (!result.ok) {
        // 422, not 401: the session is fine, so clients must not treat this as signed out.
        const pointer =
          result.reason === 'invalid_password' ? '/body/currentPassword' : '/body/newPassword';
        throw new AppError('validation', 'Request validation failed.', [
          { pointer, code: result.reason, message: 'Dəyər düzgün deyil.' },
        ]);
      }
      const cookie = customerCookie(result.session.token, result.session.maxAgeSeconds);
      return json({ state: 'password-changed' }, { headers: { 'set-cookie': cookie } });
    },
  });

  const emailChange = defineRoute({
    route: '/api/v1/account/email-change',
    auth: 'customer',
    input: { body: emailChangeBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await requestEmailChange(
        ctx.db,
        meta(ctx, request, clientIp),
        mailDeps(ctx),
        customerOf(ctx),
        body,
      );
      if (!result.ok) {
        throw new AppError('validation', 'Request validation failed.', [
          { pointer: '/body/currentPassword', code: result.reason, message: 'Dəyər düzgün deyil.' },
        ]);
      }
      // Same answer whether or not the address is free.
      return json({ state: 'email-change-requested' }, { status: 202 });
    },
  });

  const deletion = defineRoute({
    route: '/api/v1/account/deletion',
    auth: 'customer',
    input: { body: accountDeletionBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await deleteCustomerAccount(
        ctx.db,
        meta(ctx, request, clientIp),
        mailDeps(ctx),
        customerOf(ctx),
        body,
      );
      if (!result.ok) {
        throw new AppError('validation', 'Request validation failed.', [
          { pointer: '/body/currentPassword', code: result.reason, message: 'Dəyər düzgün deyil.' },
        ]);
      }
      return new Response(null, { status: 204, headers: { 'set-cookie': clearCustomerCookie() } });
    },
  });

  const addresses = defineRoute({
    route: '/api/v1/account/addresses',
    auth: 'customer',
    ...deps,
    handler: async ({ ctx }) => {
      const items = await listAddresses(ctx.db, customerOf(ctx).customerId);
      return json({ items, nextCursor: null });
    },
  });

  const addressCreate = defineRoute({
    route: '/api/v1/account/addresses',
    auth: 'customer',
    input: { body: addressCreateBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const id = customerOf(ctx).customerId;
      const created = await createAddress(ctx.db, meta(ctx, request, clientIp), id, body);
      return json(created, { status: 201 });
    },
  });

  const addressUpdate = defineRoute({
    route: '/api/v1/account/addresses/{id}',
    auth: 'customer',
    input: { body: addressPatchBody, params: addressParams },
    ...deps,
    handler: async ({ ctx, request, body, params, clientIp }) => {
      const id = customerOf(ctx).customerId;
      const req = meta(ctx, request, clientIp);
      return json(await updateAddress(ctx.db, req, id, params.id, body));
    },
  });

  const addressDelete = defineRoute({
    route: '/api/v1/account/addresses/{id}',
    auth: 'customer',
    input: { params: addressParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      const id = customerOf(ctx).customerId;
      await deleteAddress(ctx.db, meta(ctx, request, clientIp), id, params.id);
      return new Response(null, { status: 204 });
    },
  });

  return {
    profile,
    profileUpdate,
    password,
    emailChange,
    deletion,
    addresses,
    addressCreate,
    addressUpdate,
    addressDelete,
  };
}
