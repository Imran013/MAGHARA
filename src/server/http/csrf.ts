import 'server-only';
import { AppError } from '../shared';
import { isJsonContentType } from './body';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function isUnsafeMethod(method: string): boolean {
  return UNSAFE_METHODS.has(method.toUpperCase());
}

const reject = () => new AppError('csrf-rejected', 'Request origin rejected.');

/**
 * SEC-09: runs before any body parsing or DB work on POST/PUT/PATCH/DELETE.
 * - `Origin` must be present and exactly equal to the expected origin (`null` and missing fail).
 * - `Sec-Fetch-Site`, when present, must be `same-origin`.
 * - `Content-Type` must be `application/json` (`multipart/form-data` only on upload routes).
 *   A request with no body and no Content-Type (e.g. a bare logout POST) passes this last check.
 */
export function assertCsrf(
  request: Request,
  options: { origin: string; allowMultipart?: boolean },
): void {
  if (request.headers.get('origin') !== options.origin) throw reject();
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin') throw reject();

  const contentType = request.headers.get('content-type');
  if (contentType === null) {
    const length = request.headers.get('content-length');
    const hasBody =
      request.headers.has('transfer-encoding') || (length !== null && length.trim() !== '0');
    if (hasBody) throw reject();
    return;
  }
  if (isJsonContentType(contentType)) return;
  const mediaType = (contentType.split(';', 1)[0] ?? '').trim().toLowerCase();
  if (options.allowMultipart === true && mediaType === 'multipart/form-data') return;
  throw reject();
}
