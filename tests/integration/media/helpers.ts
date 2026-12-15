import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { desc, eq } from 'drizzle-orm';
import sharp from 'sharp';
import { auditLog } from '@/db/schema';
import { createAdminMediaRoutes } from '@/server/admin-api';
import {
  createOpenUploadCap,
  createSemaphore,
  createUploadLimiter,
  type OpenUploadCap,
  type Semaphore,
  type UploadLimiter,
} from '@/server/media';
import { ADMIN_ORIGIN } from '../../helpers/http';
import {
  createStaffEnv,
  freshIp,
  problemOf,
  signedIn,
  type Problem,
  type StaffEnv,
} from '../../helpers/staff';

export const MEDIA = '/api/v1/admin/media';

type User = Awaited<ReturnType<typeof signedIn>>;
type Handler = (request: Request, ctx?: never) => Promise<Response>;

export interface MediaEnv {
  env: StaffEnv;
  routes: ReturnType<typeof createAdminMediaRoutes>;
  /** media.write + catalog.read. */
  writer: User;
  /** catalog.read only. */
  reader: User;
}

export async function createMediaEnv(
  options: { semaphore?: Semaphore; limiter?: UploadLimiter; openCap?: OpenUploadCap } = {},
): Promise<MediaEnv> {
  const env = await createStaffEnv();
  const routes = createAdminMediaRoutes({
    deps: env.deps,
    mediaRoot: env.mediaRoot,
    // Own instances per environment: the process-wide defaults would couple test files.
    semaphore: createSemaphore(2),
    limiter: createUploadLimiter(1000, 60_000),
    openCap: createOpenUploadCap(100, 100),
    ...options,
  });
  const writer = await signedIn(env, 'Media Writer', ['catalog.read', 'media.write']);
  const reader = await signedIn(env, 'Media Reader', ['catalog.read']);
  return { env, routes, writer, reader };
}

export interface MediaJson {
  id: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  alt: { az: string; en: string | null };
  variants: { width: number; format: string; bytes: number | null; url: string }[];
}

// ---- Fixtures: generated in memory, tiny where possible -------------------------------------

const raw = (width: number, height: number, channels: 3 | 4 = 3) =>
  sharp({
    create: { width, height, channels, background: { r: 120, g: 80, b: 40, alpha: 1 } },
    limitInputPixels: false,
  });

export const jpegImage = (width = 320, height = 16) => raw(width, height).jpeg().toBuffer();
export const pngImage = (width = 320, height = 16) => raw(width, height, 4).png().toBuffer();
export const webpImage = (width = 320, height = 16) => raw(width, height).webp().toBuffer();

// ---- Requests --------------------------------------------------------------------------------

export interface UploadOptions {
  cookie: string;
  file?: Uint8Array | null;
  fileName?: string;
  fileType?: string;
  fields?: Record<string, string>;
  extra?: [string, string | Blob][];
  headers?: Record<string, string>;
}

export function uploadRequest(o: UploadOptions): Request {
  const form = new FormData();
  if (o.file !== null) {
    form.append(
      'file',
      new Blob([new Uint8Array(o.file ?? new Uint8Array(0))], {
        type: o.fileType ?? 'image/jpeg',
      }),
      o.fileName ?? 'photo.jpg',
    );
  }
  for (const [k, v] of Object.entries(o.fields ?? { altAz: 'Dağ mənzərəsi' })) form.append(k, v);
  for (const [k, v] of o.extra ?? []) form.append(k, v);
  return new Request(`${ADMIN_ORIGIN}${MEDIA}`, {
    method: 'POST',
    headers: {
      host: new URL(ADMIN_ORIGIN).host,
      origin: ADMIN_ORIGIN,
      'sec-fetch-site': 'same-origin',
      'x-forwarded-for': freshIp(),
      'user-agent': 'vitest',
      cookie: o.cookie,
      ...o.headers,
    },
    body: form,
  });
}

export const upload = (m: MediaEnv, o: Omit<UploadOptions, 'cookie'> & { cookie?: string }) =>
  m.routes.mediaUpload(uploadRequest({ cookie: m.writer.cookie, ...o }));

export function jsonRequest(
  method: 'GET' | 'PATCH' | 'DELETE',
  id: string,
  cookie: string,
  body?: unknown,
): Request {
  return new Request(`${ADMIN_ORIGIN}${MEDIA}/${id}`, {
    method,
    headers: {
      host: new URL(ADMIN_ORIGIN).host,
      'x-forwarded-for': freshIp(),
      cookie,
      ...(method === 'GET'
        ? {}
        : {
            origin: ADMIN_ORIGIN,
            'sec-fetch-site': 'same-origin',
            'content-type': 'application/json',
          }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export const withMediaId = (id: string) => ({ params: Promise.resolve({ id }) }) as never;

export const callWith = (handler: Handler, request: Request, id: string) =>
  handler(request, withMediaId(id));

export async function expectProblem(
  res: Response,
  status: number,
  type?: string,
): Promise<Problem> {
  const p = await problemOf(res);
  if (res.status !== status || (type !== undefined && !p.type.endsWith(`/${type}`))) {
    throw new Error(`expected ${status} ${type ?? ''}, got ${res.status} ${JSON.stringify(p)}`);
  }
  return p;
}

export async function uploadOk(
  m: MediaEnv,
  file: Uint8Array,
  extra: Partial<UploadOptions> = {},
): Promise<MediaJson> {
  const res = await upload(m, { file, ...extra });
  if (res.status !== 201) {
    throw new Error(`upload failed: ${res.status} ${JSON.stringify(await res.json())}`);
  }
  return (await res.json()) as MediaJson;
}

export async function auditRows(m: MediaEnv, action: string, entityId?: string) {
  const rows = await m.env.handle.db
    .select()
    .from(auditLog)
    .where(eq(auditLog.action, action))
    .orderBy(desc(auditLog.at));
  return entityId === undefined ? rows : rows.filter((r) => r.entityId === entityId);
}

/** Every file below the media root (relative paths), including leftovers in `.tmp`. */
export async function filesUnder(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(root.length + 1))
    .sort();
}
