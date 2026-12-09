import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { createProxy } from '@/proxy';
import { gateHost, isAdminPath } from '@/server/http';
import { ADMIN_ORIGIN, ORIGIN } from '../../helpers/http';

const cfg = { appOrigin: ORIGIN, adminOrigin: ADMIN_ORIGIN };
const proxy = createProxy(() => cfg);
const req = (origin: string, path: string, extra: Record<string, string> = {}) =>
  new NextRequest(`${origin}${path}`, { headers: { host: new URL(origin).host, ...extra } });

describe('gateHost (ADR-016)', () => {
  it.each([
    ['/admin', true],
    ['/admin/orders', true],
    ['/api/v1/admin', true],
    ['/api/v1/admin/media', true],
    ['/administrator', false],
    ['/api/v1/administrators', false],
    ['/', false],
  ])('isAdminPath(%s) is %s', (path, expected) => {
    expect(isAdminPath(path)).toBe(expected);
  });

  const host = (o: string) => new URL(o).host;
  it('storefront host: admin paths 404, everything else allowed', () => {
    expect(gateHost({ host: host(ORIGIN), pathname: '/admin' }, cfg).action).toBe('not-found');
    expect(gateHost({ host: host(ORIGIN), pathname: '/api/v1/admin/x' }, cfg).action).toBe(
      'not-found',
    );
    expect(gateHost({ host: host(ORIGIN), pathname: '/menu' }, cfg).action).toBe('allow');
  });

  it('admin host: only admin paths, assets and health; GET / redirects', () => {
    const h = host(ADMIN_ORIGIN);
    expect(gateHost({ host: h, pathname: '/admin/x' }, cfg).action).toBe('allow');
    expect(gateHost({ host: h, pathname: '/_next/static/a.js' }, cfg).action).toBe('allow');
    expect(gateHost({ host: h, pathname: '/api/health/live' }, cfg).action).toBe('allow');
    expect(gateHost({ host: h, pathname: '/' }, cfg).action).toBe('redirect-admin');
    expect(gateHost({ host: h, pathname: '/', method: 'POST' }, cfg).action).toBe('not-found');
    expect(gateHost({ host: h, pathname: '/menu' }, cfg).action).toBe('not-found');
  });

  it('unknown or missing host is 404, health excepted; matching is case-insensitive', () => {
    expect(gateHost({ host: 'evil.example', pathname: '/' }, cfg).action).toBe('not-found');
    expect(gateHost({ host: null, pathname: '/' }, cfg).action).toBe('not-found');
    expect(gateHost({ host: 'evil.example', pathname: '/api/health/ready' }, cfg).action).toBe(
      'allow',
    );
    expect(gateHost({ host: 'evil.example', pathname: '/api/health/live' }, cfg).action).toBe(
      'allow',
    );
    for (const p of ['/api/health', '/api/health/', '/api/health/other', '/api/health/live/x']) {
      expect(gateHost({ host: 'evil.example', pathname: p }, cfg).action).toBe('not-found');
    }
    expect(gateHost({ host: host(ORIGIN).toUpperCase(), pathname: '/menu' }, cfg).action).toBe(
      'allow',
    );
  });
});

describe('proxy.ts (MG-029 #10, VC-M0-05/06)', () => {
  it('adds the API security headers to /api responses', () => {
    const res = proxy(req(ORIGIN, '/api/v1/things'));
    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    );
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('puts the nonce page CSP, not the API CSP, on pages', () => {
    const res = proxy(req(ORIGIN, '/menu'));
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("'nonce-");
    expect(csp).not.toContain("default-src 'none'");
  });

  it('answers 404 with the API headers for a gated API path', () => {
    const res = proxy(req(ORIGIN, '/api/v1/admin/things'));
    expect(res.status).toBe(404);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('404s admin pages on the storefront host and redirects GET / on the admin host', () => {
    expect(proxy(req(ORIGIN, '/admin')).status).toBe(404);
    const root = proxy(req(ADMIN_ORIGIN, '/'));
    expect(root.status).toBe(307);
    expect(root.headers.get('location')).toBe(`${ADMIN_ORIGIN}/admin`);
  });

  it('is not fooled by X-Forwarded-Host: only Host counts', () => {
    const res = proxy(req(ORIGIN, '/admin', { 'x-forwarded-host': new URL(ADMIN_ORIGIN).host }));
    expect(res.status).toBe(404);
  });

  it('fails closed with 500 when configuration cannot be loaded', () => {
    const broken = createProxy(() => {
      throw new Error('bad config');
    });
    const res = broken(req(ORIGIN, '/api/v1/things'));
    expect(res.status).toBe(500);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });
});
