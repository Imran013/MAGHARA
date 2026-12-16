import 'server-only';
import type { Logger } from 'pino';
import type { z } from 'zod';
import type { PermissionCode } from '@/db/seed/catalog';
import { ConfigError, decodeSecretKey, getConfig } from '../config';
import { ANONYMOUS, type Ctx, type Db } from '../context';
import { authenticateCustomer } from '../customer';
import { authenticateStaff, type StaffAccess } from '../staff';
import { AppError, pgViolation, systemClock, type Clock } from '../shared';
import { isJsonContentType, readJsonBody } from './body';
import { assertCsrf, isUnsafeMethod } from './csrf';
import { resolveClientIp } from './client-ip';
import { gateHost, isAdminPath } from './host-gate';
import { createLogger } from './logger';
import { DomainProblem, domainProblemResponse, problemResponse, zodToFieldErrors } from './problem';
import { searchParamsToObject } from './query';
import { parseTraceId, resolveRequestId } from './request-id';

type Schema = z.ZodType;

export interface RouteInput {
  body?: Schema;
  query?: Schema;
  params?: Schema;
}

type Out<S extends Schema | undefined> = S extends Schema ? z.output<S> : undefined;

/** Inbound request deadline (SEC-11). */
export const REQUEST_DEADLINE_MS = 15_000;

export interface RouteDeps {
  /** `APP_ORIGIN`: expected `Origin` for storefront routes, base of problem `type` URIs. */
  origin: string;
  /** `ADMIN_ORIGIN` (ADR-016): expected `Origin` for `/api/v1/admin/**`. */
  adminOrigin: string;
  /** Resolves the database for `ctx.db`; defaults to the process-wide `src/db/client` handle. */
  db?: () => Promise<Db>;
  /** Override of the 15 s inbound deadline (tests). */
  deadlineMs?: number;
  logger: Logger;
  now: Clock;
  /** `TRUSTED_PROXY_CIDRS`; empty (default) means `X-Forwarded-For` is ignored. */
  trustedProxyCidrs?: readonly string[];
  /** TCP peer address if the runtime can supply it (Next route handlers cannot). */
  peerAddress?: (request: Request) => string | undefined;
}

/** Runs after CSRF and before body parsing. Anything it throws denies the request (fail closed). */
export type RouteGuard = (args: {
  ctx: Ctx;
  request: Request;
  clientIp: string | undefined;
}) => Promise<void> | void;

export interface RouteDefinition<I extends RouteInput> {
  /** Route template for logs, e.g. `/api/v1/products/{slug}`. */
  route: string;
  /**
   * `public`: no session. `staff`: `__Host-mg_staff` session + 2FA + `permission` (SEC-43, no
   * default: it must be declared). `customer`: a live `__Host-mg_session` (401 otherwise); the
   * handler still checks object-level ownership.
   */
  auth: 'public' | 'staff' | 'customer';
  /** Required when `auth: 'staff'`; `'authenticated'` = any fully verified staff session. */
  permission?: PermissionCode | 'authenticated';
  /** Needs a TOTP verification <= 10 min old, else 401 `two-factor-required` (SEC-42). */
  stepUp?: boolean;
  /** Staff session kind: `full` (default), `partial` (2FA endpoints only) or `any` (logout). */
  session?: 'full' | 'partial' | 'any';
  /**
   * `enforce` (default): CSRF guard on POST/PUT/PATCH/DELETE (SEC-09).
   * `webhook`: exempt, only for `/api/v1/payments/webhooks/*` whose handlers verify a signature.
   */
  csrf?: 'enforce' | 'webhook';
  /** Upload routes only: lets `multipart/form-data` through the CSRF content-type check. */
  allowMultipart?: boolean;
  guards?: readonly RouteGuard[];
  /**
   * `false` for routes that must not depend on the database to answer (health probes): `ctx.db`
   * is then a stub that throws on use. Default `true`: `ctx.db` is the real handle.
   */
  db?: boolean;
  input?: I;
  handler: (args: {
    ctx: Ctx;
    body: Out<I['body']>;
    query: Out<I['query']>;
    params: Out<I['params']>;
    request: Request;
    clientIp: string | undefined;
  }) => Promise<Response> | Response;
  /** Override for tests; defaults come from validated config. */
  deps?: RouteDeps;
}

/** Declared access of a route, readable by tests that enumerate routes (SEC-43). */
export interface RouteMeta {
  readonly route: string;
  readonly auth: 'public' | 'staff' | 'customer';
  readonly permission: PermissionCode | 'authenticated' | null;
  readonly stepUp: boolean;
}

export interface RouteContext {
  params?: Promise<Record<string, string | string[]>>;
}

let defaultLogger: Logger | undefined;
function defaultDeps(): RouteDeps {
  const config = getConfig();
  defaultLogger ??= createLogger(config.LOG_LEVEL, undefined, {
    hmacKey: decodeSecretKey(config.LOG_HMAC_KEY) ?? undefined,
  });
  return {
    origin: config.APP_ORIGIN,
    adminOrigin: config.ADMIN_ORIGIN,
    logger: defaultLogger,
    now: systemClock,
    trustedProxyCidrs: config.TRUSTED_PROXY_CIDRS,
  };
}

async function defaultDb(): Promise<Db> {
  const { getDbHandle } = await import('@/db/client');
  return (await getDbHandle()).db;
}

const NO_DB: Db = new Proxy({} as Db, {
  get() {
    throw new Error('ctx.db is not available on a route declared with db: false');
  },
});

export function json(
  data: unknown,
  init: { status?: number; headers?: HeadersInit } = {},
): Response {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { status: init.status ?? 200, headers });
}

function parseWith(schema: Schema | undefined, value: unknown, prefix: string): unknown {
  if (!schema) return undefined;
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new AppError(
      'validation',
      'Request validation failed.',
      zodToFieldErrors(r.error, prefix),
    );
  }
  return r.data;
}

/** Misconfiguration: log key names only, answer without detail. */
function configFailure(error: unknown, requestId: string): Response {
  const log = createLogger('error');
  if (error instanceof ConfigError) {
    log.error(
      { event: 'config.invalid', missing: error.missing, invalid: error.invalid },
      'configuration invalid',
    );
  } else {
    log.error(
      { event: 'config.invalid', errorType: error instanceof Error ? error.name : 'NonError' },
      'configuration could not be loaded',
    );
  }
  return problemResponse({ origin: null, slug: 'internal', requestId });
}

/**
 * The deferred last-Owner trigger raises 23514 at COMMIT (MG-049 note): a client-safe conflict,
 * not a 500. Nothing from the database message is forwarded.
 */
function isLastOwnerViolation(error: unknown): boolean {
  const v = pgViolation(error);
  return v?.code === '23514' && v.message.includes('at least one active Owner must remain');
}

const WEBHOOK_PREFIX = '/api/v1/payments/webhooks/';
/**
 * Admin API routes reachable without a staff session. Every other `/api/v1/admin/**` route must
 * declare `auth: 'staff'`; the route-enumeration test reads `handler.meta` to enforce it (SEC-43).
 */
export const PUBLIC_ADMIN_ROUTES: ReadonlySet<string> = new Set([
  '/api/v1/admin/auth/login',
  '/api/v1/admin/auth/invite/accept',
  '/api/v1/admin/auth/password-reset',
  '/api/v1/admin/auth/password-reset/confirm',
]);

/** Thin route adapter: CSRF -> guards -> Zod input -> handler -> RFC 9457 errors, request id, log. */
export function defineRoute<I extends RouteInput = RouteInput>(def: RouteDefinition<I>) {
  if (def.csrf === 'webhook' && !def.route.startsWith(WEBHOOK_PREFIX)) {
    throw new Error(`csrf: 'webhook' is only allowed under ${WEBHOOK_PREFIX}`);
  }
  if (def.auth === 'staff' && def.permission === undefined) {
    throw new Error(`${def.route}: auth 'staff' must declare a permission (SEC-43)`);
  }
  if (def.auth !== 'staff') {
    if (def.permission !== undefined || def.stepUp === true || def.session !== undefined) {
      throw new Error(`${def.route}: permission/stepUp/session need auth 'staff'`);
    }
  }
  const handler = async (request: Request, routeContext?: RouteContext): Promise<Response> => {
    const started = performance.now();
    const requestId = resolveRequestId(request.headers);
    const url = new URL(request.url);
    let deps: RouteDeps;
    try {
      deps = def.deps ?? defaultDeps();
    } catch (error) {
      return configFailure(error, requestId);
    }
    const trusted = deps.trustedProxyCidrs ?? [];
    const clientIp = resolveClientIp({
      peer: deps.peerAddress?.(request),
      forwardedFor: request.headers.get('x-forwarded-for'),
      trustedCidrs: trusted,
    });
    const traceId = parseTraceId(request.headers);
    const logger = deps.logger.child({
      requestId,
      route: def.route,
      method: request.method,
      ...(traceId ? { traceId } : {}),
    });
    const deadlineMs = deps.deadlineMs ?? REQUEST_DEADLINE_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let pastDeadline = false;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        pastDeadline = true;
        reject(new AppError('service-unavailable', 'The request took too long.'));
      }, deadlineMs);
    });
    deadline.catch(() => undefined); // never an unhandled rejection when the work finishes first

    // TODO(SEC-11): the deadline only stops waiting; the handler keeps running. Before the first
    // mutating or LLM route: pass an AbortSignal as ctx.signal, set DB statement_timeout, and
    // require Idempotency-Key on side-effecting POSTs so a timed-out retry cannot double-apply.
    const run = async (): Promise<Response> => {
      // 0. Host gate (ADR-016): admin routes only on the admin host, storefront never on it.
      const gate = gateHost(
        { host: request.headers.get('host'), pathname: url.pathname, method: request.method },
        { appOrigin: deps.origin, adminOrigin: deps.adminOrigin },
      );
      if (gate.action !== 'allow') throw new AppError('not-found', 'Not found.');
      // 1. CSRF before anything reads the body or touches the DB. The expected Origin depends on
      //    the route group (ADR-016).
      if (def.csrf !== 'webhook' && isUnsafeMethod(request.method)) {
        assertCsrf(request, {
          origin: isAdminPath(url.pathname) ? deps.adminOrigin : deps.origin,
          allowMultipart: def.allowMultipart === true,
        });
      }
      const db = def.db === false ? NO_DB : await (deps.db ?? defaultDb)();
      let ctx: Ctx = { actor: ANONYMOUS, requestId, now: deps.now, logger, db };
      // 2. Staff authentication + permission, before the body is read; then guards.
      if (def.auth === 'staff' && def.permission !== undefined) {
        const access: StaffAccess = {
          permission: def.permission,
          ...(def.stepUp === true ? { stepUp: true } : {}),
          ...(def.session ? { session: def.session } : {}),
        };
        try {
          const staff = await authenticateStaff(
            db,
            request.headers.get('cookie'),
            deps.now(),
            access,
          );
          ctx = { ...ctx, actor: { kind: 'staff', id: staff.userId }, staff };
        } catch (error) {
          if (error instanceof AppError && error.slug === 'forbidden') {
            logger.warn(
              { event: 'security.permission_denied', permission: def.permission },
              'permission denied',
            );
          }
          throw error;
        }
      }
      if (def.auth === 'customer') {
        const customer = await authenticateCustomer(db, request.headers.get('cookie'), deps.now());
        ctx = { ...ctx, actor: { kind: 'customer', id: customer.customerId }, customer };
      }
      // Guards; any throw denies the request.
      for (const guard of def.guards ?? []) await guard({ ctx, request, clientIp });
      // 3. Input.
      let body: unknown;
      if (def.input?.body) {
        if (!isJsonContentType(request.headers.get('content-type'))) {
          throw new AppError('unsupported-media-type', 'Content-Type must be application/json.');
        }
        body = parseWith(def.input.body, await readJsonBody(request), '/body');
      }
      const query = parseWith(def.input?.query, searchParamsToObject(url.searchParams), '/query');
      const rawParams = routeContext?.params ? await routeContext.params : {};
      const params = parseWith(def.input?.params, rawParams, '/params');
      return await def.handler({
        ctx,
        request,
        clientIp,
        body: body as Out<I['body']>,
        query: query as Out<I['query']>,
        params: params as Out<I['params']>,
      });
    };

    let response: Response;
    try {
      // The race loser keeps running; report how it ends, without any payload.
      const work = run();
      work.then(
        () => {
          if (pastDeadline) logger.warn({ event: 'request.after_deadline' }, 'late completion');
        },
        () => {
          if (pastDeadline) logger.warn({ event: 'request.after_deadline' }, 'late error');
        },
      );
      response = await Promise.race([work, deadline]);
    } catch (error) {
      if (error instanceof AppError) {
        if (error.slug === 'csrf-rejected') {
          logger.warn({ event: 'security.csrf_rejected' }, 'csrf rejected');
        }
        response = problemResponse({
          origin: deps.origin,
          slug: error.slug,
          detail: error.message,
          instance: url.pathname,
          requestId,
          errors: error.errors,
          retryAfterSeconds: error.retryAfterSeconds,
        });
      } else if (error instanceof DomainProblem) {
        response = domainProblemResponse(error, {
          origin: deps.origin,
          instance: url.pathname,
          requestId,
        });
      } else if (isLastOwnerViolation(error)) {
        logger.warn(
          { event: 'staff.last_owner_guard' },
          'last active Owner guard rejected a change',
        );
        response = problemResponse({
          origin: deps.origin,
          slug: 'conflict',
          detail: 'At least one active Owner must remain.',
          instance: url.pathname,
          requestId,
        });
      } else {
        // Unknown error: server-side log (name + stack frames only), never exposed.
        logger.error({ err: error }, 'unhandled error');
        response = problemResponse({ origin: deps.origin, slug: 'internal', requestId });
      }
    }

    clearTimeout(timer);
    const headers = new Headers(response.headers);
    // SEC-10: no CORS, whatever a handler tried to set.
    for (const name of [...headers.keys()]) {
      if (name.startsWith('access-control-')) headers.delete(name);
    }
    headers.set('x-request-id', requestId);
    if (!headers.has('cache-control')) headers.set('cache-control', 'private, no-store');
    const finalResponse = new Response(response.body, { status: response.status, headers });
    logger.info(
      { status: finalResponse.status, durationMs: Math.round(performance.now() - started) },
      'request completed',
    );
    return finalResponse;
  };
  const meta: RouteMeta = {
    route: def.route,
    auth: def.auth,
    permission: def.permission ?? null,
    stepUp: def.stepUp === true,
  };
  return Object.assign(handler, { meta });
}
