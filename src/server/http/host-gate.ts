import 'server-only';

/** ADR-016: which origin a request addresses, by its `Host` header only (never used to build URLs). */
export interface HostGateConfig {
  appOrigin: string;
  adminOrigin: string;
}

export type HostGateDecision =
  { action: 'allow' } | { action: 'not-found' } | { action: 'redirect-admin' };

/** True for the admin page prefix and the admin API prefix. */
export function isAdminPath(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/api/v1/admin' ||
    pathname.startsWith('/api/v1/admin/')
  );
}

const hostOfOrigin = (origin: string): string => new URL(origin).host.toLowerCase();

/** Exactly the two probe endpoints are reached by container/IP hosts, so they allow any host. */
const isHealthPath = (p: string) => p === '/api/health/live' || p === '/api/health/ready';
/** Framework assets and dev media are shared by both hosts. */
const isSharedAsset = (p: string) => p.startsWith('/_next/') || p.startsWith('/media/');

/**
 * Admin paths only on the admin host; storefront paths never on the admin host; unknown host 404.
 * `GET /` on the admin host redirects to `/admin`.
 */
export function gateHost(
  input: { host: string | null; pathname: string; method?: string },
  config: HostGateConfig,
): HostGateDecision {
  if (isHealthPath(input.pathname)) return { action: 'allow' };
  const host = (input.host ?? '').trim().toLowerCase();
  const admin = host !== '' && host === hostOfOrigin(config.adminOrigin);
  const storefront = host !== '' && host === hostOfOrigin(config.appOrigin);
  if (!admin && !storefront) return { action: 'not-found' };
  if (storefront)
    return isAdminPath(input.pathname) ? { action: 'not-found' } : { action: 'allow' };
  if (isAdminPath(input.pathname) || isSharedAsset(input.pathname)) return { action: 'allow' };
  if (input.pathname === '/' && (input.method ?? 'GET').toUpperCase() === 'GET') {
    return { action: 'redirect-admin' };
  }
  return { action: 'not-found' };
}
