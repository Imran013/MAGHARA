import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { absoluteUrl, defineRoute, json, resolveClientIp } from '@/server/http';
import { makeDeps, ORIGIN, post, hostReq } from '../../helpers/http';

const TRUSTED = ['172.28.0.0/24'];

describe('SEC-12 client IP (VC-M0-10)', () => {
  it('ignores X-Forwarded-For from a peer outside TRUSTED_PROXY_CIDRS', () => {
    expect(
      resolveClientIp({ peer: '203.0.113.9', forwardedFor: '1.2.3.4', trustedCidrs: TRUSTED }),
    ).toBe('203.0.113.9');
  });

  it('uses the first untrusted address from the right when the peer is a trusted proxy', () => {
    expect(
      resolveClientIp({ peer: '172.28.0.2', forwardedFor: '198.51.100.7', trustedCidrs: TRUSTED }),
    ).toBe('198.51.100.7');
    // a client-forged left entry cannot win over what the proxy appended
    expect(
      resolveClientIp({
        peer: '172.28.0.2',
        forwardedFor: '1.2.3.4, 198.51.100.7, 172.28.0.5',
        trustedCidrs: TRUSTED,
      }),
    ).toBe('198.51.100.7');
  });

  it('ignores the header entirely when nothing is trusted', () => {
    expect(resolveClientIp({ peer: '172.28.0.2', forwardedFor: '1.2.3.4', trustedCidrs: [] })).toBe(
      '172.28.0.2',
    );
    expect(resolveClientIp({ forwardedFor: '1.2.3.4', trustedCidrs: [] })).toBeUndefined();
  });

  it('falls back to the peer on a malformed chain and normalises IPv4-mapped IPv6', () => {
    expect(
      resolveClientIp({ peer: '172.28.0.2', forwardedFor: 'garbage', trustedCidrs: TRUSTED }),
    ).toBe('172.28.0.2');
    expect(
      resolveClientIp({
        peer: '::ffff:172.28.0.2',
        forwardedFor: '198.51.100.7',
        trustedCidrs: TRUSTED,
      }),
    ).toBe('198.51.100.7');
    expect(
      resolveClientIp({
        peer: '::ffff:203.0.113.9',
        forwardedFor: '1.2.3.4',
        trustedCidrs: TRUSTED,
      }),
    ).toBe('203.0.113.9');
  });

  it('supports IPv6 proxies and clients', () => {
    expect(
      resolveClientIp({
        peer: 'fd00::2',
        forwardedFor: '2001:db8::7',
        trustedCidrs: ['fd00::/64'],
      }),
    ).toBe('2001:db8::7');
  });

  it('is applied by defineRoute and exposed to the handler', async () => {
    const t = makeDeps({ trustedProxyCidrs: TRUSTED, peerAddress: () => '203.0.113.9' });
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      input: { body: z.strictObject({}) },
      deps: t.deps,
      handler: ({ clientIp }) => json({ clientIp }),
    });
    const res = await h(post('/api/v1/things', {}, { 'x-forwarded-for': '1.2.3.4' }));
    expect(await res.json()).toEqual({ clientIp: '203.0.113.9' });
  });
});

describe('absolute URLs come from APP_ORIGIN only', () => {
  it('builds from the configured origin and ignores Host/X-Forwarded-Host', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      deps: t.deps,
      handler: () => json({ link: absoluteUrl(t.deps.origin, '/hesab/sifre-berpasi') }),
    });
    const res = await h(
      hostReq(`${ORIGIN}/api/v1/things`, {
        headers: { 'x-forwarded-host': 'evil.example' },
      }),
    );
    expect(await res.json()).toEqual({ link: `${ORIGIN}/hesab/sifre-berpasi` });
  });

  it('answers 404 under a forged Host, with APP_ORIGIN problem URLs only', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      deps: t.deps,
      handler: () => json({}),
    });
    const res = await h(hostReq(`${ORIGIN}/api/v1/things`, { headers: { host: 'evil.example' } }));
    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('evil.example');
  });

  it('uses APP_ORIGIN for problem type URLs even under a forged Host', async () => {
    const t = makeDeps();
    const h = defineRoute({
      route: '/api/v1/things',
      auth: 'public',
      deps: t.deps,
      handler: () => {
        throw new Error('x');
      },
    });
    const res = await h(
      hostReq(`${ORIGIN}/api/v1/things`, { headers: { 'x-forwarded-host': 'evil.example' } }),
    );
    expect(await res.text()).not.toContain('evil.example');
  });

  it.each(['//evil.example', '/\\evil.example', 'https://evil.example', 'x', ''])(
    'absoluteUrl rejects %j',
    (path) => {
      expect(() => absoluteUrl(ORIGIN, path)).toThrow(TypeError);
    },
  );
});
