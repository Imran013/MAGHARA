import 'server-only';
import {
  staffEnrollBody,
  staffInviteAcceptBody,
  staffLoginBody,
  staffRecoveryBody,
  staffStepUpBody,
  staffTotpBody,
  type StaffMe,
} from '@/contracts/staff-auth';
import type { Ctx, StaffPrincipal } from '../context';
import { defineRoute, json, type RouteDeps } from '../http';
import { AppError } from '../shared';
import {
  acceptInvite,
  clearStaffCookie,
  confirmEnrollment,
  getStaffAuthConfig,
  loginWithPassword,
  logout,
  readStaffCookie,
  staffCookie,
  startEnrollment,
  verifySecondFactor,
  type AuthRequest,
  type CreatedSession,
  type StaffAuthConfig,
} from '../staff';

export interface AdminAuthRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: TOTP key material. Production reads `TOTP_ENC_KEY` lazily. */
  readonly auth?: StaffAuthConfig;
}

const REJECTED = () => new AppError('unauthenticated', 'The credentials or code are not valid.');

function requestMeta(ctx: Ctx, request: Request, ip: string | undefined): AuthRequest {
  return {
    now: ctx.now(),
    requestId: ctx.requestId,
    ip,
    userAgent: request.headers.get('user-agent') ?? undefined,
  };
}

const withSession = (session: CreatedSession): HeadersInit => ({
  'set-cookie': staffCookie(session.token, session.maxAgeSeconds),
});

function staffOf(ctx: Ctx): StaffPrincipal {
  if (!ctx.staff) throw new AppError('unauthenticated', 'Authentication required.');
  return ctx.staff;
}

/**
 * HTTP adapters for `/api/v1/admin/auth/**` (api-contracts.md section 5.3). Thin: parse, call the
 * staff module, map the outcome to a response. All of them are served on ADMIN_ORIGIN only.
 */
export function createAdminAuthRoutes(options: AdminAuthRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const cfg = (): StaffAuthConfig => options.auth ?? getStaffAuthConfig();

  const login = defineRoute({
    route: '/api/v1/admin/auth/login',
    auth: 'public',
    input: { body: staffLoginBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await loginWithPassword(ctx.db, cfg(), requestMeta(ctx, request, clientIp), {
        email: body.email,
        password: body.password,
        presentedToken: readStaffCookie(request.headers.get('cookie')),
      });
      if (!result.ok) throw REJECTED();
      return json(
        { state: 'two-factor-required', method: result.method },
        { headers: withSession(result.session) },
      );
    },
  });

  const totp = defineRoute({
    route: '/api/v1/admin/auth/totp',
    auth: 'staff',
    permission: 'authenticated',
    session: 'partial',
    input: { body: staffTotpBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await verifySecondFactor(
        ctx.db,
        cfg(),
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        { totpCode: body.code },
        'login',
      );
      if (!result.ok || !result.session) throw REJECTED();
      return json({ state: 'authenticated' }, { headers: withSession(result.session) });
    },
  });

  const enroll = defineRoute({
    route: '/api/v1/admin/auth/totp/enroll',
    auth: 'staff',
    permission: 'authenticated',
    session: 'partial',
    input: { body: staffEnrollBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const meta = requestMeta(ctx, request, clientIp);
      if (!('code' in body)) {
        return json(await startEnrollment(ctx.db, cfg(), meta, staffOf(ctx)));
      }
      const result = await confirmEnrollment(ctx.db, cfg(), meta, staffOf(ctx), body.code);
      if (!result.ok) throw REJECTED();
      return json(
        { state: 'authenticated', recoveryCodes: result.recoveryCodes },
        { headers: withSession(result.session) },
      );
    },
  });

  const recovery = defineRoute({
    route: '/api/v1/admin/auth/recovery',
    auth: 'staff',
    permission: 'authenticated',
    session: 'partial',
    input: { body: staffRecoveryBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await verifySecondFactor(
        ctx.db,
        cfg(),
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        { recoveryCode: body.recoveryCode },
        'login',
      );
      if (!result.ok || !result.session) throw REJECTED();
      return json({ state: 'authenticated' }, { headers: withSession(result.session) });
    },
  });

  const stepUp = defineRoute({
    route: '/api/v1/admin/auth/step-up',
    auth: 'staff',
    permission: 'authenticated',
    input: { body: staffStepUpBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await verifySecondFactor(
        ctx.db,
        cfg(),
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        'totpCode' in body ? { totpCode: body.totpCode } : { recoveryCode: body.recoveryCode },
        'step-up',
      );
      if (!result.ok) throw REJECTED();
      return json({ state: 'verified' });
    },
  });

  const logoutRoute = defineRoute({
    route: '/api/v1/admin/auth/logout',
    auth: 'staff',
    permission: 'authenticated',
    session: 'any',
    ...deps,
    handler: async ({ ctx, request, clientIp }) => {
      await logout(ctx.db, requestMeta(ctx, request, clientIp), staffOf(ctx));
      return new Response(null, { status: 204, headers: { 'set-cookie': clearStaffCookie() } });
    },
  });

  const me = defineRoute({
    route: '/api/v1/admin/auth/me',
    auth: 'staff',
    permission: 'authenticated',
    ...deps,
    handler: ({ ctx }) => {
      const s = staffOf(ctx);
      const body: StaffMe = {
        id: s.userId,
        email: s.email,
        fullName: s.fullName,
        role: { id: s.role.id, name: s.role.name, isOwner: s.role.isOwner },
        permissions: [...s.permissions].sort(),
        session: {
          expiresAt: s.expiresAt.toISOString(),
          absoluteExpiresAt: s.absoluteExpiresAt.toISOString(),
          twoFactorVerifiedAt: s.twoFactorVerifiedAt?.toISOString() ?? null,
        },
      };
      return json(body);
    },
  });

  const inviteAccept = defineRoute({
    route: '/api/v1/admin/auth/invite/accept',
    auth: 'public',
    input: { body: staffInviteAcceptBody },
    ...deps,
    handler: async ({ ctx, request, body, clientIp }) => {
      const result = await acceptInvite(ctx.db, requestMeta(ctx, request, clientIp), body);
      if (!result.ok) {
        const pointer = result.reason === 'invalid_token' ? '/body/token' : '/body/newPassword';
        throw new AppError('validation', 'Request validation failed.', [
          { pointer, code: result.reason, message: 'Dəyər düzgün deyil.' },
        ]);
      }
      return json({ state: 'password-set' });
    },
  });

  return { login, totp, enroll, recovery, stepUp, logout: logoutRoute, me, inviteAccept };
}
