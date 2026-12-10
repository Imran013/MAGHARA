import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  // PGlite (local/test database) loads WASM and extension bundles by file path; bundling breaks that.
  serverExternalPackages: ['@electric-sql/pglite'],
  reactStrictMode: true,
  // ADR-016: the admin host used with `next dev -H 127.0.0.1` (ignored outside development).
  allowedDevOrigins: ['admin.localhost'],
  // SEC-15: no remote image optimisation; media is served from /media by Caddy.
  images: { remotePatterns: [] },
  // SEC-08: static security headers for pages and assets (API responses get theirs in proxy.ts).
  // The CSP and HSTS are per-request and live in proxy.ts only.
  async headers() {
    return [
      {
        source: '/((?!api/).*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value:
              'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
          },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
