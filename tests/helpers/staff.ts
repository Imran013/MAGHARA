import { eq } from 'drizzle-orm';
import type { DbHandle } from '@/db/driver';
import { staffRolePermissions, staffRoles, staffUsers } from '@/db/schema';
import { createAdminAuthRoutes } from '@/server/admin-api';
import { defineRoute, json, type RouteDeps } from '@/server/http';
import { hashPassword, totpCodeAt, type StaffAuthConfig } from '@/server/staff';
import { decryptTotpSecret } from '@/server/staff';
import { createMigratedDb } from '../integration/db/helpers';
import { ADMIN_ORIGIN, makeDeps } from './http';

export const TEST_PASSWORD = 'correct horse battery staple';
export const TOTP_KEY_BYTES = Uint8Array.from({ length: 32 }, (_, i) => i + 1);
export const AUTH_CFG: StaffAuthConfig = {
  totp: { id: 1, key: TOTP_KEY_BYTES },
  hmacKey: Uint8Array.from({ length: 32 }, (_, i) => 255 - i),
};

export interface Clock {
  now: Date;
  advance(ms: number): void;
}

export interface StaffEnv {
  handle: DbHandle;
  clock: Clock;
  deps: RouteDeps;
  routes: ReturnType<typeof createAdminAuthRoutes>;
  /** A route that needs `staff.manage` + step-up, for guard tests. */
  guarded: (request: Request) => Promise<Response>;
  /** A route that needs only `orders.read`. */
  readOnly: (request: Request) => Promise<Response>;
  lines: () => Record<string, unknown>[];
  close(): Promise<void>;
}

/** A migrated PGlite database with the auth routes wired to a controllable clock. */
export async function createStaffEnv(
  start = '2026-12-09T09:00:00Z',
  existing?: DbHandle,
): Promise<StaffEnv> {
  const handle = existing ?? (await createMigratedDb());
  const clock: Clock = {
    now: new Date(start),
    advance(ms) {
      clock.now = new Date(clock.now.getTime() + ms);
    },
  };
  const made = makeDeps({
    db: async () => handle.db,
    now: () => clock.now,
    // The test client has no socket: X-Forwarded-For is honoured from the loopback range.
    trustedProxyCidrs: ['127.0.0.1/32'],
  });
  const routes = createAdminAuthRoutes({ deps: made.deps, auth: AUTH_CFG });
  const guarded = defineRoute({
    route: '/api/v1/admin/test/guarded',
    auth: 'staff',
    permission: 'staff.manage',
    stepUp: true,
    deps: made.deps,
    handler: () => json({ ok: true }),
  });
  const readOnly = defineRoute({
    route: '/api/v1/admin/test/read',
    auth: 'staff',
    permission: 'orders.read',
    deps: made.deps,
    handler: ({ ctx }) => json({ ok: true, actor: ctx.actor }),
  });
  return {
    handle,
    clock,
    deps: made.deps,
    routes,
    guarded,
    readOnly,
    lines: made.lines,
    close: () => handle.close(),
  };
}

export interface CreateStaffInput {
  email: string;
  role?: 'Owner' | 'Manager' | 'Support' | 'Order operator' | 'Catalog editor';
  status?: 'active' | 'invited' | 'disabled';
  password?: string | null;
}

let counter = 0;
export const uniqueEmail = (prefix = 'staff') => `${prefix}${++counter}@example.invalid`;

/** Inserts a staff user directly (tests only; production creates staff through the CLIs). */
export async function createStaff(
  env: StaffEnv,
  input: Partial<CreateStaffInput> = {},
): Promise<{ id: string; email: string; password: string }> {
  const db = env.handle.db;
  const email = input.email ?? uniqueEmail();
  const [role] = await db
    .select({ id: staffRoles.id })
    .from(staffRoles)
    .where(eq(staffRoles.name, input.role ?? 'Support'));
  if (!role) throw new Error('role missing');
  const status = input.status ?? 'active';
  const password = input.password ?? TEST_PASSWORD;
  const [row] = await db
    .insert(staffUsers)
    .values({
      email,
      fullName: 'Test Staff',
      roleId: role.id,
      status,
      passwordHash: status === 'invited' ? null : await hashPassword(password),
    })
    .returning({ id: staffUsers.id });
  if (!row) throw new Error('insert failed');
  return { id: row.id, email, password };
}

export async function grantPermission(env: StaffEnv, roleName: string, code: string) {
  const [role] = await env.handle.db
    .select({ id: staffRoles.id })
    .from(staffRoles)
    .where(eq(staffRoles.name, roleName));
  if (!role) throw new Error('role missing');
  await env.handle.db
    .insert(staffRolePermissions)
    .values({ roleId: role.id, permissionCode: code })
    .onConflictDoNothing();
}

let ipCounter = 0;
/** A fresh client IP per call so the per-IP limit does not interfere with unrelated assertions. */
export const freshIp = () => `10.${(++ipCounter >> 8) & 255}.${ipCounter & 255}.7`;

export function adminRequest(
  path: string,
  init: {
    method?: 'GET' | 'POST';
    body?: unknown;
    cookie?: string;
    ip?: string;
    headers?: Record<string, string>;
  } = {},
): Request {
  const method = init.method ?? 'POST';
  const headers: Record<string, string> = {
    host: new URL(ADMIN_ORIGIN).host,
    'x-forwarded-for': init.ip ?? freshIp(),
    'user-agent': 'vitest',
    ...(method === 'POST'
      ? {
          origin: ADMIN_ORIGIN,
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
        }
      : {}),
    ...(init.cookie ? { cookie: init.cookie } : {}),
    ...init.headers,
  };
  return new Request(`${ADMIN_ORIGIN}${path}`, {
    method,
    headers,
    ...(method === 'POST' && init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
}

/** `name=value` of the staff cookie from a response, or undefined. */
export function cookieOf(res: Response): string | undefined {
  const header = res.headers.get('set-cookie');
  return header?.split(';', 1)[0];
}

export interface Problem {
  type: string;
  status: number;
  requestId: string;
  detail?: string;
  errors?: { pointer: string; code: string }[];
}

export async function problemOf(res: Response): Promise<Problem> {
  return (await res.json()) as Problem;
}

/** Current TOTP code for a user's stored secret (decrypts it as the server would). */
export async function currentCode(env: StaffEnv, userId: string, offsetSteps = 0): Promise<string> {
  const [row] = await env.handle.db
    .select({ blob: staffUsers.totpSecretEnc, keyId: staffUsers.totpKeyId })
    .from(staffUsers)
    .where(eq(staffUsers.id, userId));
  if (!row?.blob || row.keyId === null) throw new Error('no totp secret');
  const secret = decryptTotpSecret(row.blob, userId, row.keyId, AUTH_CFG.totp);
  if (!secret) throw new Error('cannot decrypt');
  return totpCodeAt(secret, new Date(env.clock.now.getTime() + offsetSteps * 30_000));
}

/** Full login: password, enrolment or TOTP. Returns the fully authenticated cookie. */
export async function fullLogin(
  env: StaffEnv,
  user: { id: string; email: string; password: string },
): Promise<{ cookie: string; recoveryCodes?: string[] }> {
  const login = await env.routes.login(
    adminRequest('/api/v1/admin/auth/login', {
      body: { email: user.email, password: user.password },
    }),
  );
  if (login.status !== 200) throw new Error(`login failed: ${login.status}`);
  const partial = cookieOf(login);
  if (!partial) throw new Error('no cookie');
  const method = ((await login.json()) as { method: string }).method;
  if (method === 'enroll') {
    const start = await env.routes.enroll(
      adminRequest('/api/v1/admin/auth/totp/enroll', { body: {}, cookie: partial }),
    );
    if (start.status !== 200) throw new Error(`enrol start failed: ${start.status}`);
    const done = await env.routes.enroll(
      adminRequest('/api/v1/admin/auth/totp/enroll', {
        body: { code: await currentCode(env, user.id) },
        cookie: partial,
      }),
    );
    if (done.status !== 200) throw new Error(`enrol confirm failed: ${done.status}`);
    const body = (await done.json()) as { recoveryCodes: string[] };
    return { cookie: cookieOf(done) ?? '', recoveryCodes: body.recoveryCodes };
  }
  // A TOTP step is single-use: move to the next one so back-to-back logins are not replays.
  env.clock.advance(30_000);
  const totp = await env.routes.totp(
    adminRequest('/api/v1/admin/auth/totp', {
      body: { code: await currentCode(env, user.id) },
      cookie: partial,
    }),
  );
  if (totp.status !== 200) throw new Error(`totp failed: ${totp.status}`);
  return { cookie: cookieOf(totp) ?? '' };
}
