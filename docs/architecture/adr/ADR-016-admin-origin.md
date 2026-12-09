# ADR-016 — Admin served on a separate origin (`ADMIN_ORIGIN`) by the same app

- Status: Proposed · Date: 2026-12-08 · Task: MG-025 · Deciders: software-architect (Team Lead to accept). Closes threat-model AR-1 / SEC-48 (ASVS 3.5.4). Amends ADR-005 (CSRF origin, cookies) and ADR-012 (Caddy site blocks). **Security-relevant: security-engineer verification.**

## Context
ADR-001 serves the storefront, `/admin` and `/api/v1` from one Next.js app on one origin. Threat T3.6: staff browse the storefront with the same browser. Any script that runs on a storefront page (stored XSS from catalog/content, a dependency bug) runs in the same origin as `/api/v1/admin/*`. It can call admin endpoints with the staff cookie, and the CSRF Origin check passes because the origin is the same. The nonce CSP (SEC-07) is then the only control. Constraints: one VPS (ADR-012), no paid services, `next dev` in the sandbox, SEO.

## Options
1. **Same app, second host name (`admin.<domain>`) routed by Caddy. Host-only cookies and an exact Origin check isolate the realms.** Cost: one DNS record and one free certificate.
2. Keep one origin and rely on CSP. Free, but one CSP regression (for example, a later `'unsafe-inline'`) turns storefront XSS into admin takeover.
3. Separate admin application or container. Strongest isolation, but it duplicates the build, deploy and module wiring. Rejected (ADR-001).

## Decision
Option 1.
- **Origins.** New required env var `ADMIN_ORIGIN`, next to `APP_ORIGIN`. Rules:
  - Both are absolute `http(s)` origins with no path and no trailing slash.
  - Their hosts differ.
  - Both use `https://` in `staging` and `production`.
  - Examples: production `https://<domain>` + `https://admin.<domain>`; staging `https://staging.<domain>` + `https://admin.staging.<domain>`; local compose `https://localhost` + `https://admin.localhost`; sandbox-dev `http://localhost:3000` + `http://admin.localhost:3000`.
- **Paths stay unchanged.** The admin keeps the `/admin/**` page prefix and the `/api/v1/admin/**` API prefix on the admin host, so routing remains path-based (no host rewrites). `GET /` on the admin host redirects to `/admin`.
- **Edge (Caddy), two site blocks** for the same `app:3000` upstream:
  - Storefront host: `respond 404` for `/admin`, `/admin/*`, `/api/v1/admin`, `/api/v1/admin/*`.
  - Admin host: proxies only `/admin*`, `/api/v1/admin/*`, `/_next/*`, `/media/*` (same volume and headers as the storefront block) and `/` (redirect). Everything else gets 404.
  - Admin host: adds `X-Robots-Tag: noindex, nofollow` to every response, and `/robots.txt` answers `Disallow: /`.
  - The staging admin host is behind the same basic auth/IP allowlist as staging (SEC-93).
- **App (defence in depth; the edge is not trusted alone).**
  - `proxy.ts` classifies each request by its `Host` header against the two configured hosts.
  - Admin paths on a non-admin host → 404. Non-admin paths on the admin host → 404, except `/_next/*`, `/media/*` in dev and `/api/health/*`. Unknown host → 404.
  - `Host` is used only for this classification, never to build URLs (SEC-12).
  - Authorization still happens in `defineRoute`/`requireStaffPage` (SEC-43).
- **CSRF** (amends ADR-005 and SEC-09). The expected `Origin` is chosen by route group:
  - `/api/v1/admin/**` must carry `Origin == ADMIN_ORIGIN`.
  - Every other mutating `/api/v1/**` route must carry `Origin == APP_ORIGIN`.
  - `Sec-Fetch-Site`, when present, must be `same-origin`. A storefront-to-admin request is `same-site` and is rejected.
- **Cookies.** `__Host-mg_staff` is set only by admin-host responses. The `__Host-` prefix makes it host-only, so it never reaches the storefront host. Customer and cart cookies are set only by storefront-host responses. SameSite values stay as in SEC-33.
- **Absolute URLs.** One helper `absoluteUrl(realm, path)`. Realm `staff` (staff invite, staff password reset, alerts linking to the admin) uses `ADMIN_ORIGIN`; realm `customer` and provider return/callback URLs use `APP_ORIGIN`.
- **CSP.** The admin uses the same nonce CSP. Its media is served from its own host (`img-src 'self'`). The admin live preview (SEC-57) is a route on the admin host, so `frame-ancestors 'self'` keeps working.
- **Local dev.**
  - `next dev -H 127.0.0.1` serves both hosts. `*.localhost` resolves to loopback in Chromium and Firefox (Playwright uses system Chrome).
  - `next.config.ts` lists `admin.localhost` in `allowedDevOrigins` for development only.
  - The M1 spike confirms that `__Host-` cookies set over `http://admin.localhost:3000` are accepted by Chrome. If not, sandbox-dev E2E of admin flows runs through the local Caddy stack over HTTPS. Cookie names are never changed per environment.
- **SEO.**
  - Positive: the admin is now unreachable on the indexed host.
  - The storefront sitemap and canonical URLs use only `APP_ORIGIN`.
  - The storefront `robots.txt` may keep `Disallow: /admin` (harmless).
- **Timing.** Implemented in M1 before any staff login exists (config key in M0 with MG-024 follow-up; Caddy block with the devops follow-up). Until the domain is known (Q-19), the production values are placeholders.

## Consequences
- + Storefront XSS cannot read or use the staff session. The cookie is not sent cross-host, cross-origin reads are blocked (no CORS, SEC-10), and admin mutations need the admin Origin.
- + No new service, image, or bill. One app, one deploy.
- − One more required env var, one more DNS record and certificate, and one more Caddy site block.
- − Admin URLs are a little redundant (`admin.<domain>/admin/...`). This is accepted for path-based routing simplicity.
- Follow-ups: backend (config + `proxy.ts` host gate + CSRF origin per group + `absoluteUrl`), devops (Caddyfile second site block, `ADMIN_SITE_ADDRESS` in compose), frontend (admin links use the admin origin), security-engineer verification (SEC-48 tests).

## Revisit when
The admin moves to its own deployable (scale or team split), or a CDN/WAF is introduced (then the admin host bypasses the CDN).
