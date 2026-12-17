import 'server-only';
import { emailChangeConfirmBody } from '@/contracts/account';
import {
  loginBody,
  passwordResetConfirmBody,
  passwordResetRequestBody,
  registerBody,
  resendVerificationBody,
  verifyEmailBody,
  type CustomerMe,
} from '@/contracts/customer-auth';
import { clearCartCookie, mergeGuestCart, readCartCookie } from '../cart';
import { getConfig } from '../config';
import type { CustomerPrincipal, Ctx } from '../context';
import {
  clearCustomerCookie,
  confirmCustomerPasswordReset,
  confirmEmailChange,
  confirmEmailVerification,
  customerCookie,
  getCustomerAuthConfig,
  loginCustomer,
  logoutAllCustomerSessions,
  logoutCustomer,
  readCustomerCookie,
  registerCustomer,
  requestCustomerPasswordReset,
  resendVerification,
  type CustomerAuthConfig,
  type CustomerRequest,
  type MailDeps,
} from '../customer';
import { defineRoute, json, type RouteDeps } from '../http';
import { getMailer, type Mailer } from '../mail';
import { AppError } from '../shared';

export interface CustomerAuthRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: key material for audit pseudonyms. */
  readonly auth?: CustomerAuthConfig;
  /** Test seam: outbound mail. Production uses the transport from validated config. */
  readonly mailer?: Mailer;
}

const REJECTED = () => new AppError('unauthenticated', 'The credentials are not valid.');

const validation = (pointer: string, code: string) =>
  new AppError('validation', 'Request validation failed.', [
    { pointer, code, message: 'Dəyər düzgün deyil.' },
  ]);

function meta(ctx: Ctx, request: Request, ip: string | undefined): CustomerRequest {
  return {
    now: ctx.now(),
    requestId: ctx.requestId,
    ip,
    userAgent: request.headers.get('user-agent') ?? undefined,
  };
}

function customerOf(ctx: Ctx): CustomerPrincipal {
  if (!ctx.customer) throw new AppError('unauthenticated', 'Authentication required.');
  return ctx.customer;
}

/**
 * HTTP adapters for the customer auth endpoints under `/api/v1/auth/**` (api-contracts.md
 * section 5.2), served on `APP_ORIGIN`. Thin: parse, call the customer module, map the outcome.
 */
export function createCustomerAuthRoutes(options: CustomerAuthRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cfg = (): CustomerAuthConfig => options.auth ?? getCustomerAuthConfig();
  const mailDeps = (ctx: Ctx): MailDeps => ({
    mailer: options.mailer ?? getMailer(),
    appOrigin: options.deps?.origin ?? getConfig().APP_ORIGIN,
    onBackgroundError: (errorType) =>
      ctx.logger.error(
        { event: 'customer.background_failed', errorType },
        'background step failed',
      ),
  });

  const register = defineRoute({
    route: '/api/v1/auth/register',
    auth: 'public',
    input: { body: registerBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await registerCustomer(
        ctx.db,
        cfg(),
        meta(ctx, request, clientIp),
        mailDeps(ctx),
        body,
      );
      if (!result.ok) throw validation('/body/password', result.reason);
      // Same answer whether the address was new or taken (SEC-25); no cookie, no session.
      return json({ state: 'verification-sent' }, { status: 202 });
    },
  });

  const login = defineRoute({
    route: '/api/v1/auth/login',
    auth: 'public',
    input: { body: loginBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await loginCustomer(ctx.db, cfg(), meta(ctx, request, clientIp), {
        ...body,
        presentedToken: readCustomerCookie(request.headers.get('cookie')),
      });
      if (!result.ok) throw REJECTED();
      const headers = new Headers({
        'set-cookie': customerCookie(result.session.token, result.session.maxAgeSeconds),
      });
      const guestCart = readCartCookie(request.headers.get('cookie'));
      if (guestCart !== undefined) {
        // The sign-in already succeeded: a failed merge keeps the guest cookie for the next one.
        try {
          await mergeGuestCart(ctx.db, result.customerId, guestCart, ctx.now());
          headers.append('set-cookie', clearCartCookie());
        } catch (error) {
          ctx.logger.error({ event: 'cart.merge_failed', err: error }, 'guest cart merge failed');
        }
      }
      return json({ state: 'authenticated' }, { headers });
    },
  });

  const logout = defineRoute({
    route: '/api/v1/auth/logout',
    auth: 'public',
    ...deps,
    handler: async ({ ctx, request, clientIp }) => {
      await logoutCustomer(
        ctx.db,
        meta(ctx, request, clientIp),
        readCustomerCookie(request.headers.get('cookie')),
      );
      // Always clears the cookie, even when the session was already gone (SEC-37).
      return new Response(null, { status: 204, headers: { 'set-cookie': clearCustomerCookie() } });
    },
  });

  const logoutAll = defineRoute({
    route: '/api/v1/auth/logout-all',
    auth: 'customer',
    ...deps,
    handler: async ({ ctx, request, clientIp }) => {
      await logoutAllCustomerSessions(ctx.db, meta(ctx, request, clientIp), customerOf(ctx));
      return new Response(null, { status: 204, headers: { 'set-cookie': clearCustomerCookie() } });
    },
  });

  const me = defineRoute({
    route: '/api/v1/auth/me',
    auth: 'customer',
    ...deps,
    handler: ({ ctx }) => {
      const c = customerOf(ctx);
      const result: CustomerMe = {
        id: c.customerId,
        email: c.email,
        fullName: c.fullName,
        phone: c.phone,
        emailVerified: c.emailVerified,
        marketingConsent: c.marketingConsent,
        preferredLocale: c.preferredLocale,
        session: {
          expiresAt: c.expiresAt.toISOString(),
          absoluteExpiresAt: c.absoluteExpiresAt.toISOString(),
        },
      };
      return json(result);
    },
  });

  const verifyEmail = defineRoute({
    route: '/api/v1/auth/verify-email',
    auth: 'public',
    input: { body: verifyEmailBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await confirmEmailVerification(ctx.db, meta(ctx, request, clientIp), body);
      if (result === 'invalid') throw validation('/body/token', 'invalid_token');
      return json({ state: 'email-verified', alreadyVerified: result === 'already_verified' });
    },
  });

  const emailChangeConfirm = defineRoute({
    route: '/api/v1/auth/email-change/confirm',
    auth: 'public',
    input: { body: emailChangeConfirmBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await confirmEmailChange(
        ctx.db,
        meta(ctx, request, clientIp),
        mailDeps(ctx),
        body,
      );
      if (result === 'invalid') throw validation('/body/token', 'invalid_token');
      return json({ state: 'email-changed' });
    },
  });

  const resend = defineRoute({
    route: '/api/v1/auth/verify-email/resend',
    auth: 'customer',
    input: { body: resendVerificationBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      await resendVerification(
        ctx.db,
        meta(ctx, request, clientIp),
        mailDeps(ctx),
        customerOf(ctx),
        body,
      );
      return json({ state: 'accepted' }, { status: 202 });
    },
  });

  const passwordReset = defineRoute({
    route: '/api/v1/auth/password-reset',
    auth: 'public',
    input: { body: passwordResetRequestBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      await requestCustomerPasswordReset(
        ctx.db,
        cfg(),
        meta(ctx, request, clientIp),
        mailDeps(ctx),
        body,
      );
      // Always the same answer (SEC-29): the caller learns nothing about the address.
      return json({ state: 'accepted' }, { status: 202 });
    },
  });

  const passwordResetConfirm = defineRoute({
    route: '/api/v1/auth/password-reset/confirm',
    auth: 'public',
    input: { body: passwordResetConfirmBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await confirmCustomerPasswordReset(
        ctx.db,
        meta(ctx, request, clientIp),
        mailDeps(ctx),
        body,
      );
      if (!result.ok) {
        throw validation(
          result.reason === 'invalid_token' ? '/body/token' : '/body/newPassword',
          result.reason,
        );
      }
      // Not signed in automatically; every session was revoked.
      return json({ state: 'password-reset' });
    },
  });

  return {
    register,
    login,
    logout,
    logoutAll,
    me,
    verifyEmail,
    emailChangeConfirm,
    resend,
    passwordReset,
    passwordResetConfirm,
  };
}
