import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { DbHandle } from '@/db/driver';
import { staffRolePermissions, staffRoles, staffUsers } from '@/db/schema';
import {
  createAdminAuthRoutes,
  createAdminCatalogAttributeRoutes,
  createAdminCatalogProductRoutes,
  createAdminCatalogTaxonomyRoutes,
  createAdminDeliveryRoutes,
  createAdminInventoryRoutes,
  createAdminMediaRoutes,
  createAdminOrderRoutes,
  createAdminPaymentRoutes,
  createAdminStaffRoutes,
} from '@/server/admin-api';
import { createAdminDiscoveryRoutes } from '@/lib/discovery';
import { createAdminCustomerRoutes } from '@/server/admin-customers';
import { createAdminContentRoutes } from '@/server/admin-content';
import { createAdminPromotionRoutes } from '@/server/admin-promotions';
import { createAdminGiftBoxRoutes } from '@/lib/giftboxes';
import { createAdminPackagingRoutes } from '@/lib/packaging';
import type { MailMessage, Mailer } from '@/server/mail';
import { defineRoute, json, type RouteDeps } from '@/server/http';
import { hashPassword, totpCodeAt, type StaffAuthConfig } from '@/server/staff';
import { decryptTotpSecret } from '@/server/staff';
import { createMigratedDb } from '../integration/db/helpers';
import { createPaymentRuntime } from '@/server/payments';
import { ADMIN_ORIGIN, makeDeps, ORIGIN } from './http';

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

export const CURSOR_KEY = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 255);

/** In-memory mailer: tests read what would have been sent. `failNext` makes the next send throw. */
export function captureMailer(): { mailer: Mailer; sent: MailMessage[]; failNext(): void } {
  const sent: MailMessage[] = [];
  let fail = false;
  return {
    sent,
    failNext: () => {
      fail = true;
    },
    mailer: {
      send(message) {
        if (fail) {
          fail = false;
          return Promise.reject(new Error('smtp down'));
        }
        sent.push(message);
        return Promise.resolve();
      },
    },
  };
}

/** The one-time token from the `#t=` fragment of the link in a mail. */
export function tokenFromMail(message: MailMessage): string {
  const m = /#t=([A-Z2-7]+)/.exec(message.text);
  if (!m?.[1]) throw new Error('no token link in mail');
  return m[1];
}

export interface StaffEnv {
  handle: DbHandle;
  clock: Clock;
  deps: RouteDeps;
  routes: ReturnType<typeof createAdminAuthRoutes>;
  /** Staff-management routes (roles, staff, invitations, audit viewer). */
  admin: ReturnType<typeof createAdminStaffRoutes>;
  /** Catalog taxonomy routes (categories, brands). */
  catalog: ReturnType<typeof createAdminCatalogTaxonomyRoutes>;
  /** Catalog attribute routes (attributes, options). */
  attributes: ReturnType<typeof createAdminCatalogAttributeRoutes>;
  /** Catalog product routes (products, variants, lifecycle). */
  products: ReturnType<typeof createAdminCatalogProductRoutes>;
  /** Inventory routes (stock list, adjustments, movements). */
  inventory: ReturnType<typeof createAdminInventoryRoutes>;
  /** Packaging option routes (S4.1). */
  packaging: ReturnType<typeof createAdminPackagingRoutes>;
  /** Curated gift box routes (S4.2). */
  giftBoxes: ReturnType<typeof createAdminGiftBoxRoutes>;
  /** Discovery flow routes (S3.5). */
  discovery: ReturnType<typeof createAdminDiscoveryRoutes>;
  /** Delivery configuration routes (S5.2). */
  delivery: ReturnType<typeof createAdminDeliveryRoutes>;
  /** Admin order routes (shipment transitions, S5.6). */
  orders: ReturnType<typeof createAdminOrderRoutes>;
  /** Admin customer routes (S7.6). */
  customers: ReturnType<typeof createAdminCustomerRoutes>;
  /** Promotion administration routes (S8.3). */
  promotions: ReturnType<typeof createAdminPromotionRoutes>;
  /** Content administration routes (M9: pages, home blocks, navigation, settings). */
  content: ReturnType<typeof createAdminContentRoutes>;
  /** Cache tags the content routes asked to invalidate (test spy). */
  invalidated: string[];
  /** Payment administration routes (S6.5). */
  payments: ReturnType<typeof createAdminPaymentRoutes>;
  /** Media routes (upload, get, alt, delete); files go to a temp directory. */
  media: ReturnType<typeof createAdminMediaRoutes>;
  /** Directory the media routes write to. */
  mediaRoot: string;
  mail: ReturnType<typeof captureMailer>;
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
  const mail = captureMailer();
  const routes = createAdminAuthRoutes({ deps: made.deps, auth: AUTH_CFG, mailer: mail.mailer });
  const admin = createAdminStaffRoutes({
    deps: made.deps,
    mailer: mail.mailer,
    cursorKey: CURSOR_KEY,
    hmacKey: AUTH_CFG.hmacKey,
  });
  const catalog = createAdminCatalogTaxonomyRoutes({ deps: made.deps });
  const attributes = createAdminCatalogAttributeRoutes({ deps: made.deps });
  const products = createAdminCatalogProductRoutes({ deps: made.deps, cursorKey: CURSOR_KEY });
  const inventory = createAdminInventoryRoutes({ deps: made.deps, cursorKey: CURSOR_KEY });
  const packaging = createAdminPackagingRoutes({ deps: made.deps });
  const giftBoxes = createAdminGiftBoxRoutes({ deps: made.deps, cursorKey: CURSOR_KEY });
  const discovery = createAdminDiscoveryRoutes({ deps: made.deps });
  const delivery = createAdminDeliveryRoutes({ deps: made.deps });
  const mediaRoot = await mkdtemp(join(tmpdir(), 'mg-media-'));
  const orders = createAdminOrderRoutes({ deps: made.deps, cursorKey: CURSOR_KEY });
  const customers = createAdminCustomerRoutes({ deps: made.deps, cursorKey: CURSOR_KEY });
  const promotions = createAdminPromotionRoutes({ deps: made.deps });
  const invalidated: string[] = [];
  const content = createAdminContentRoutes({
    deps: made.deps,
    invalidate: (tags) => {
      invalidated.push(...tags);
    },
  });
  const payments = createAdminPaymentRoutes({
    cursorKey: CURSOR_KEY,
    deps: made.deps,
    payments: createPaymentRuntime({
      APP_ENV: 'test',
      APP_ORIGIN: ORIGIN,
      PAYMENT_PROVIDER: 'sandbox',
      SANDBOX_WEBHOOK_SECRET: 'ab'.repeat(32),
    }),
  });
  const media = createAdminMediaRoutes({ deps: made.deps, mediaRoot });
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
    admin,
    catalog,
    attributes,
    products,
    inventory,
    packaging,
    giftBoxes,
    discovery,
    delivery,
    orders,
    customers,
    promotions,
    content,
    invalidated,
    payments,
    media,
    mediaRoot,
    mail,
    guarded,
    readOnly,
    lines: made.lines,
    close: async () => {
      await handle.close();
      await rm(mediaRoot, { recursive: true, force: true });
    },
  };
}

export interface CreateStaffInput {
  email: string;
  /** A seeded role name or a custom role created with `createRole`. */
  role?: string;
  status?: 'active' | 'invited' | 'disabled';
  password?: string | null;
}

let counter = 0;
// Per-process run id: a persistent PostgreSQL test DB keeps rows between runs, so a bare counter collides.
const runId = Math.random().toString(36).slice(2, 8);
export const uniqueEmail = (prefix = 'staff') => `${prefix}${runId}-${++counter}@example.invalid`;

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

/** Inserts a custom role with the given permissions (tests only). Returns its id. */
export async function createRole(
  env: StaffEnv,
  name: string,
  permissions: readonly string[],
): Promise<string> {
  const [row] = await env.handle.db
    .insert(staffRoles)
    .values({ name })
    .returning({ id: staffRoles.id });
  if (!row) throw new Error('role insert failed');
  if (permissions.length > 0) {
    await env.handle.db
      .insert(staffRolePermissions)
      .values(permissions.map((permissionCode) => ({ roleId: row.id, permissionCode })));
  }
  return row.id;
}

export async function roleIdOf(env: StaffEnv, name: string): Promise<string> {
  const [row] = await env.handle.db
    .select({ id: staffRoles.id })
    .from(staffRoles)
    .where(eq(staffRoles.name, name));
  if (!row) throw new Error(`role ${name} missing`);
  return row.id;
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
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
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
    ...(method !== 'GET'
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
    ...(method !== 'GET' && init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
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

/** Route context as Next passes it to a dynamic route. */
export const withId = (id: string) => ({ params: Promise.resolve({ id }) });

let adminCounter = 0;
/**
 * A signed-in staff member of `role` (a custom role is created on first use). The session is
 * freshly verified, so step-up routes work until the clock advances past 10 minutes.
 */
export async function signedIn(
  env: StaffEnv,
  role: string,
  permissions?: readonly string[],
): Promise<{ id: string; email: string; password: string; cookie: string }> {
  if (permissions) {
    await createRole(env, role, permissions).catch(() => undefined);
  }
  const user = await createStaff(env, { role, email: uniqueEmail(`adm${++adminCounter}`) });
  const { cookie } = await fullLogin(env, user);
  return { ...user, cookie };
}

/** Moves the clock past the step-up window and refreshes it with a TOTP code. */
export async function refreshStepUp(
  env: StaffEnv,
  user: { id: string; cookie: string },
): Promise<void> {
  env.clock.advance(30_000);
  const res = await env.routes.stepUp(
    adminRequest('/api/v1/admin/auth/step-up', {
      body: { totpCode: await currentCode(env, user.id) },
      cookie: user.cookie,
    }),
  );
  if (res.status !== 200) throw new Error(`step-up failed: ${res.status}`);
}
