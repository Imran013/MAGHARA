import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import createIntlMiddleware from 'next-intl/middleware';
import { DEFAULT_LOCALE, isLocale } from '@/contracts/locales';
import { routing } from '@/i18n/routing';
import { getConfig } from '@/server/config';
import { gateHost, isAdminPath, type HostGateConfig } from '@/server/http';

/**
 * Cross-cutting request work only (ADR-016, SEC-17). Order (ADR-022 §1.1): host gate, then locale
 * routing (next-intl, storefront pages only), then the per-request page CSP nonce (SEC-07). It never
 * decides authorization; handlers re-check. `/api/**`, admin paths and framework assets skip locale
 * routing.
 */
const API_HEADERS: Readonly<Record<string, string>> = {
  // JSON/problem responses are never rendered or framed.
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
  'referrer-policy': 'no-referrer',
};

function withApiHeaders(response: NextResponse, pathname: string): NextResponse {
  if (pathname.startsWith('/api/')) {
    for (const [name, value] of Object.entries(API_HEADERS)) response.headers.set(name, value);
  }
  return response;
}

const handleI18n = createIntlMiddleware(routing);

export interface ProxyOptions {
  /** Production adds `upgrade-insecure-requests` (HSTS is Caddy's, SEC-08: one layer per header); development allows `unsafe-eval` for React. */
  production?: boolean;
  /** Test seam: the nonce generator (default: 128 random bits, base64). */
  nonce?: () => string;
}

function randomNonce(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
}

/** SEC-07: page CSP with a fresh nonce. */
export function buildPageCsp(nonce: string, production: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${production ? '' : " 'unsafe-eval'"}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    ...(production ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

/** Locale shown in `Content-Language`: only ever a value from the LOCALES constant. */
function contentLanguage(pathname: string): string {
  const first = pathname.split('/')[1];
  return isLocale(first) ? first : DEFAULT_LOCALE;
}

const skipsLocaleRouting = (p: string) =>
  isAdminPath(p) ||
  p.startsWith('/_next/') ||
  p.startsWith('/media/') ||
  // The provider return route handler (SEC-73) has no locale page.
  p.startsWith('/odenis/return/');

export function createProxy(origins: () => HostGateConfig, options: ProxyOptions = {}) {
  const production = options.production ?? process.env['NODE_ENV'] === 'production';
  const makeNonce = options.nonce ?? randomNonce;
  return function proxy(request: NextRequest): NextResponse {
    const { pathname } = request.nextUrl;
    let gateConfig: HostGateConfig;
    try {
      gateConfig = origins();
    } catch {
      // Misconfiguration: fail closed without detail (the route handlers log the key names).
      return withApiHeaders(new NextResponse(null, { status: 500 }), pathname);
    }
    const decision = gateHost(
      { host: request.headers.get('host'), pathname, method: request.method },
      gateConfig,
    );
    if (decision.action === 'not-found') {
      return withApiHeaders(new NextResponse(null, { status: 404 }), pathname);
    }
    if (decision.action === 'redirect-admin') {
      return NextResponse.redirect(new URL('/admin', gateConfig.adminOrigin), 307);
    }
    if (pathname.startsWith('/api/')) return withApiHeaders(NextResponse.next(), pathname);

    // Page request: the nonce reaches Next through the request CSP header, the browser through the response.
    const nonce = makeNonce();
    const csp = buildPageCsp(nonce, production);
    const requestHeaders = new Headers(request.headers);
    requestHeaders.set('x-nonce', nonce);
    requestHeaders.set('content-security-policy', csp);

    const response = skipsLocaleRouting(pathname)
      ? NextResponse.next({ request: { headers: requestHeaders } })
      : handleI18n(new NextRequest(request, { headers: requestHeaders }));
    response.headers.set('content-security-policy', csp);
    response.headers.set(
      'content-language',
      isAdminPath(pathname) ? DEFAULT_LOCALE : contentLanguage(pathname),
    );
    return response;
  };
}

export const proxy = createProxy(() => {
  const config = getConfig();
  return { appOrigin: config.APP_ORIGIN, adminOrigin: config.ADMIN_ORIGIN };
});

export const config = {
  // Static assets and image optimisation never pass through the proxy.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|gif|svg|ico|webp|avif|woff2?|txt|xml)$).*)',
  ],
};
