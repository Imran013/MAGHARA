import 'server-only';

/**
 * Builds an absolute URL from the configured `APP_ORIGIN` (SEC-12). Never derive origins from
 * `Host`, `X-Forwarded-Host` or `request.url`. `path` must be a single-slash relative path.
 */
export function absoluteUrl(origin: string, path: string): string {
  if (!/^\/(?![/\\])/.test(path)) throw new TypeError('path must be a same-origin relative path');
  return `${origin.replace(/\/+$/, '')}${path}`;
}
