import 'server-only';
import { mediaPatchBody } from '@/contracts/media-admin';
import { idParams } from '@/contracts/staff-admin';
import { getConfig } from '../config';
import { defineRoute, json, type RouteDeps } from '../http';
import {
  MediaStore,
  deleteMedia,
  getMedia,
  parseUpload,
  updateMediaAlt,
  openUploadCap,
  uploadLimiter,
  uploadMedia,
  uploadSemaphore,
  type OpenUploadCap,
  type Semaphore,
  type UploadLimiter,
} from '../media';
import { AppError } from '../shared';
import { requestMeta, staffOf } from './common';

export interface AdminMediaRouteOptions {
  /** Test seam: route deps (clock, logger, db). Production reads validated config. */
  readonly deps?: RouteDeps;
  /** Test seam: directory for stored files; production uses `MEDIA_ROOT`. */
  readonly mediaRoot?: string;
  /** Test seams; production shares the process-wide instances (decision D5). */
  readonly semaphore?: Semaphore;
  readonly limiter?: UploadLimiter;
  readonly openCap?: OpenUploadCap;
}

const notFound = () => new AppError('not-found', 'Not found.');
/** Seconds a refused concurrent upload should wait before retrying. */
const BUSY_RETRY_SECONDS = 5;

/**
 * HTTP adapters for media (plan docs/architecture/m2-catalog-admin-plan.md section 3.4). The upload
 * checks the per-staff limit before reading the body, then takes one of the process-wide
 * processing slots after the (bounded) body is in, so a slow client cannot hold a slot.
 */
export function createAdminMediaRoutes(options: AdminMediaRouteOptions = {}) {
  const deps = options.deps ? { deps: options.deps } : {};
  const semaphore = options.semaphore ?? uploadSemaphore;
  const limiter = options.limiter ?? uploadLimiter;
  const openCap = options.openCap ?? openUploadCap;
  const store = () => new MediaStore(options.mediaRoot ?? getConfig().MEDIA_ROOT);

  const mediaUpload = defineRoute({
    route: '/api/v1/admin/media',
    auth: 'staff',
    permission: 'media.write',
    allowMultipart: true,
    ...deps,
    handler: async ({ ctx, request, clientIp }) => {
      const staff = staffOf(ctx);
      // In-flight cap first: counts the request from entry until the response, so slow bodies
      // hold a slot; checked before any body byte is read and always released below.
      const releaseOpen = openCap.tryEnter(staff.userId);
      if (!releaseOpen) {
        throw new AppError(
          'rate-limited',
          'Too many uploads in progress. Try again shortly.',
          undefined,
          {
            retryAfterSeconds: BUSY_RETRY_SECONDS,
          },
        );
      }
      try {
        const wait = limiter.hit(staff.userId, ctx.now());
        if (wait !== null) {
          throw new AppError('rate-limited', 'Too many uploads. Try again later.', undefined, {
            retryAfterSeconds: wait,
          });
        }
        const upload = await parseUpload(request);
        const release = semaphore.tryAcquire();
        if (!release) {
          throw new AppError('rate-limited', 'The server is busy processing images.', undefined, {
            retryAfterSeconds: BUSY_RETRY_SECONDS,
          });
        }
        try {
          const media = await uploadMedia(
            ctx.db,
            store(),
            requestMeta(ctx, request, clientIp),
            staff,
            upload,
          );
          return json(media, {
            status: 201,
            headers: { location: `/api/v1/admin/media/${media.id}` },
          });
        } finally {
          release();
        }
      } finally {
        releaseOpen();
      }
    },
  });

  const mediaGet = defineRoute({
    route: '/api/v1/admin/media/{id}',
    auth: 'staff',
    permission: 'catalog.read',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, params }) => {
      const media = await getMedia(ctx.db, params.id);
      if (!media) throw notFound();
      return json(media);
    },
  });

  const mediaPatch = defineRoute({
    route: '/api/v1/admin/media/{id}',
    auth: 'staff',
    permission: 'media.write',
    input: { params: idParams, body: mediaPatchBody },
    ...deps,
    handler: async ({ ctx, request, params, body, clientIp }) =>
      json(
        await updateMediaAlt(
          ctx.db,
          requestMeta(ctx, request, clientIp),
          staffOf(ctx),
          params.id,
          body,
        ),
      ),
  });

  const mediaDelete = defineRoute({
    route: '/api/v1/admin/media/{id}',
    auth: 'staff',
    permission: 'media.write',
    input: { params: idParams },
    ...deps,
    handler: async ({ ctx, request, params, clientIp }) => {
      await deleteMedia(
        ctx.db,
        store(),
        requestMeta(ctx, request, clientIp),
        staffOf(ctx),
        params.id,
      );
      return new Response(null, { status: 204 });
    },
  });

  return { mediaUpload, mediaGet, mediaPatch, mediaDelete };
}
