// Typed calls for the media admin API (`/api/v1/admin/media`). Media has no version (last write wins)
// and no list endpoint: a gallery is built from `ProductDto.media` ids plus one GET per id.
import type { MediaDto, MediaPatchBody } from '@/contracts/media-admin';
import {
  adminFetch,
  fieldCodes,
  problemSlug,
  type AdminFailure,
  type AdminResult,
} from '../admin-api';

export const MEDIA_PATH = '/api/v1/admin/media';

export function getMedia(id: string): Promise<AdminResult<MediaDto>> {
  return adminFetch<MediaDto>('GET', `${MEDIA_PATH}/${id}`);
}

export function patchMedia(id: string, body: MediaPatchBody): Promise<AdminResult<MediaDto>> {
  return adminFetch<MediaDto>('PATCH', `${MEDIA_PATH}/${id}`, { body });
}

export function deleteMedia(id: string): Promise<AdminResult<null>> {
  return adminFetch<null>('DELETE', `${MEDIA_PATH}/${id}`);
}

/** Failure built from an upload response (status, problem JSON text, `Retry-After` header). */
export function uploadFailure(
  status: number,
  bodyText: string,
  retryAfterHeader: string | null,
): AdminFailure {
  let problem: unknown = null;
  try {
    problem = JSON.parse(bodyText);
  } catch {
    problem = null;
  }
  const seconds = Number(retryAfterHeader);
  return {
    ok: false,
    status,
    slug: problemSlug((problem as { type?: unknown } | null)?.type),
    fields: fieldCodes(problem),
    ...(Number.isFinite(seconds) && seconds > 0 ? { retryAfter: seconds } : {}),
  };
}

export interface UploadHandle {
  result: Promise<AdminResult<MediaDto>>;
  abort: () => void;
}

/**
 * Multipart upload with progress (`fetch` has no upload progress). `onProgress` gets 0..100; at 100
 * the server is still processing (synchronous resize), so callers then show "processing".
 */
export function uploadMedia(
  file: File,
  alt: { az: string; en?: string },
  onProgress: (percent: number) => void,
): UploadHandle {
  const xhr = new XMLHttpRequest();
  const result = new Promise<AdminResult<MediaDto>>((resolve) => {
    xhr.open('POST', MEDIA_PATH);
    xhr.withCredentials = true;
    xhr.setRequestHeader('accept', 'application/json');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        let data: MediaDto | null = null;
        try {
          data = JSON.parse(xhr.responseText) as MediaDto;
        } catch {
          data = null;
        }
        resolve(
          data === null
            ? { ok: false, status: xhr.status, slug: 'internal', fields: {} }
            : { ok: true, status: xhr.status, data },
        );
        return;
      }
      resolve(uploadFailure(xhr.status, xhr.responseText, xhr.getResponseHeader('retry-after')));
    };
    xhr.onerror = () => resolve({ ok: false, status: 0, slug: 'network', fields: {} });
    xhr.onabort = () => resolve({ ok: false, status: 0, slug: 'aborted', fields: {} });
    const form = new FormData();
    form.set('file', file);
    form.set('altAz', alt.az);
    if (alt.en !== undefined && alt.en !== '') form.set('altEn', alt.en);
    xhr.send(form);
  });
  return { result, abort: () => xhr.abort() };
}
