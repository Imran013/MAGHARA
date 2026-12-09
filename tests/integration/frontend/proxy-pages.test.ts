import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { buildPageCsp, createProxy } from '@/proxy';
import { ADMIN_ORIGIN, ORIGIN } from '../../helpers/http';

const cfg = { appOrigin: ORIGIN, adminOrigin: ADMIN_ORIGIN };
const NONCE = 'dGVzdC1ub25jZS0xMjM0NQ==';
const prod = createProxy(() => cfg, { production: true, nonce: () => NONCE });
const dev = createProxy(() => cfg, { production: false, nonce: () => NONCE });
const req = (origin: string, path: string, extra: Record<string, string> = {}, method = 'GET') =>
  new NextRequest(`${origin}${path}`, {
    method,
    headers: { host: new URL(origin).host, ...extra },
  });

const rewriteOf = (r: Response) => r.headers.get('x-middleware-rewrite');
const forwarded = (r: Response, name: string) => r.headers.get(`x-middleware-request-${name}`);

describe('page CSP and nonce (SEC-07)', () => {
  it('sets the SEC-07 policy with the nonce on storefront pages', () => {
    const csp = prod(req(ORIGIN, '/')).headers.get('content-security-policy') ?? '';
    expect(csp).toContain(`script-src 'self' 'nonce-${NONCE}' 'strict-dynamic'`);
    expect(csp).toContain(`style-src 'self' 'nonce-${NONCE}'`);
    for (const d of [
      "default-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      'upgrade-insecure-requests',
    ]) {
      expect(csp).toContain(d);
    }
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
  });

  it('forwards the nonce and the policy to Next as request headers, through the locale rewrite', () => {
    const res = prod(req(ORIGIN, '/en'));
    expect(forwarded(res, 'x-nonce')).toBe(NONCE);
    expect(forwarded(res, 'content-security-policy')).toContain(`'nonce-${NONCE}'`);
  });

  it('uses a fresh 128-bit nonce per request by default', () => {
    const p = createProxy(() => cfg, { production: true });
    const nonce = (r: Response) =>
      /'nonce-([^']+)'/.exec(r.headers.get('content-security-policy')!)![1]!;
    const a = nonce(p(req(ORIGIN, '/')));
    const b = nonce(p(req(ORIGIN, '/')));
    expect(a).not.toBe(b);
    expect(Buffer.from(a, 'base64')).toHaveLength(16);
  });

  it('allows unsafe-eval only outside production and never unsafe-inline', () => {
    expect(buildPageCsp(NONCE, false)).toContain("'unsafe-eval'");
    expect(buildPageCsp(NONCE, false)).not.toContain('unsafe-inline');
    expect(buildPageCsp(NONCE, false)).not.toContain('upgrade-insecure-requests');
    expect(dev(req(ORIGIN, '/')).headers.get('strict-transport-security')).toBeNull();
  });

  it('never sets HSTS itself: Caddy owns it (SEC-08, one layer per header)', () => {
    expect(prod(req(ORIGIN, '/')).headers.get('strict-transport-security')).toBeNull();
  });

  it('admin pages on the admin host get the CSP, no locale routing, Content-Language az', () => {
    const res = prod(req(ADMIN_ORIGIN, '/admin'));
    expect(res.headers.get('content-security-policy')).toContain(`'nonce-${NONCE}'`);
    expect(rewriteOf(res)).toBeNull();
    expect(res.headers.get('content-language')).toBe('az');
  });
});

describe('API responses are unchanged', () => {
  it('keeps the JSON CSP and skips nonce and locale routing', () => {
    const res = prod(req(ORIGIN, '/api/v1/anything'));
    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect(forwarded(res, 'x-nonce')).toBeNull();
    expect(rewriteOf(res)).toBeNull();
    expect(res.headers.get('content-language')).toBeNull();
    expect(res.headers.get('strict-transport-security')).toBeNull();
  });
});

describe('locale routing (ADR-022 §1.1)', () => {
  it('serves az unprefixed (internal rewrite to /az) and en under /en', () => {
    const az = prod(req(ORIGIN, '/'));
    expect(rewriteOf(az)).toBe(`${ORIGIN}/az`);
    expect(az.headers.get('content-language')).toBe('az');
    const en = prod(req(ORIGIN, '/en'));
    // Prefixed paths already match the route: pass through, no rewrite and no redirect.
    expect(rewriteOf(en)).toBeNull();
    expect(en.headers.get('x-middleware-next')).toBe('1');
    expect(en.headers.get('location')).toBeNull();
    expect(en.headers.get('content-language')).toBe('en');
  });

  it('localises fixed segments', () => {
    expect(rewriteOf(prod(req(ORIGIN, '/en/catalog')))).toBe(`${ORIGIN}/en/kataloq`);
    expect(rewriteOf(prod(req(ORIGIN, '/kataloq')))).toBe(`${ORIGIN}/az/kataloq`);
  });

  it('does not detect the language: Accept-Language and a locale cookie are ignored', () => {
    const res = prod(
      req(ORIGIN, '/', { 'accept-language': 'en-US,en;q=0.9', cookie: 'NEXT_LOCALE=en' }),
    );
    expect(rewriteOf(res)).toBe(`${ORIGIN}/az`);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('builds no Link header from the request (alternateLinks: false)', () => {
    expect(prod(req(ORIGIN, '/')).headers.get('link')).toBeNull();
    expect(prod(req(ORIGIN, '/en')).headers.get('link')).toBeNull();
  });

  it('redirects the default-locale prefix to the unprefixed path, relative to the request', () => {
    const res = prod(req(ORIGIN, '/az/kataloq'));
    expect(res.status).toBeGreaterThanOrEqual(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/kataloq');
  });

  it('an unknown prefix is not a locale: it is routed as an az path (the catch-all then 404s), never redirected', () => {
    const res = prod(req(ORIGIN, '/xx/kataloq'));
    expect(res.headers.get('location')).toBeNull();
    expect(rewriteOf(res)).toBe(`${ORIGIN}/az/xx/kataloq`);
    expect(res.headers.get('content-language')).toBe('az');
  });

  it('an open-redirect style path never produces a redirect (CVE-2026-40299)', () => {
    for (const p of [
      '/en//evil.example',
      '//evil.example',
      '/%2F%2Fevil.example',
      '/en/\\evil.example',
    ]) {
      const loc = prod(req(ORIGIN, p)).headers.get('location');
      if (loc !== null) expect(new URL(loc, ORIGIN).origin).toBe(ORIGIN);
    }
  });
});

describe('host gate runs first', () => {
  it('unknown host and storefront admin path are 404 without CSP or locale work', () => {
    for (const r of [
      req('https://evil.example', '/en'),
      req(ORIGIN, '/admin'),
      req(ORIGIN, '/api/v1/admin/x'),
    ]) {
      const res = prod(r);
      expect(res.status).toBe(404);
      expect(rewriteOf(res)).toBeNull();
      expect(res.headers.get('content-language')).toBeNull();
    }
  });

  it('gates on the Host header, not the host of the request URL (LES-008)', () => {
    const spoofed = new NextRequest(`${ORIGIN}/en`, { headers: { host: 'evil.example' } });
    expect(prod(spoofed).status).toBe(404);
    const adminHostOnUrl = new NextRequest(`${ADMIN_ORIGIN}/admin`, {
      headers: { host: new URL(ORIGIN).host },
    });
    expect(prod(adminHostOnUrl).status).toBe(404);
  });

  it('the admin host does not serve storefront pages and redirects GET /', () => {
    expect(prod(req(ADMIN_ORIGIN, '/en')).status).toBe(404);
    expect(prod(req(ADMIN_ORIGIN, '/')).status).toBe(307);
  });

  it('a misconfigured origin fails closed with 500', () => {
    const broken = createProxy(() => {
      throw new Error('bad config');
    });
    expect(broken(req(ORIGIN, '/')).status).toBe(500);
  });
});
