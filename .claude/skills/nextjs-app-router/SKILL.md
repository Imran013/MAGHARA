---
name: nextjs-app-router
description: Next.js 16 App Router rules for MAĞARA - Server vs Client Components, proxy.ts, thin route handlers under /api/v1, Cache Components and revalidation tags, standalone output, local fonts, CSP nonces, instrumentation.ts, and the no-Server-Actions rule. Use when writing or reviewing any page, layout, route handler, proxy, or Next config.
---

# Next.js App Router (MAĞARA)

Version scope: Next.js 16.5.x, React 19.3.x (ADR-002). Docs: https://nextjs.org/docs (App Router, version 16). If behaviour differs from this file, the pinned-version docs win; report the drift.

## Hard project rules
- No Server Actions (ADR-004). All mutations go through `/api/v1` route handlers; forms call them with `fetch` or a plain form POST handled by a route handler.
- No `middleware.ts`; use `src/proxy.ts` (Node runtime) for cross-cutting request work only: request id, CSP nonce, coarse redirects. Authorization is never decided in the proxy alone; re-check in the handler/module.
- No Tailwind, no Google Fonts CDN. Fonts: `next/font/local` pointing at self-hosted `@fontsource-variable` files (latin + latin-ext). CSS Modules + `docs/design/tokens.css`.
- `output: 'standalone'` in `next.config`; Docker copies `.next/standalone`, `.next/static`, `public`.
- Single locale `az` via next-intl (see `next-intl-az`); `<html lang="az">`.

## Server vs Client
- Default to Server Components. Add `'use client'` only at the smallest leaf that needs state, effects, browser APIs, or React Aria interactivity.
- Server Components read data by calling module public functions (`src/server/<module>/index.ts`) directly, not by fetching our own API.
- Pass only serializable props across the boundary. Never import server-only modules into client files; mark them `import 'server-only'`.
- `params` and `searchParams` are async in 16: `const { slug } = await params`.
- Never read secrets or `process.env` of server config in client code; only `NEXT_PUBLIC_*` is exposed (avoid it unless truly public).

## Route handlers (`app/api/v1/**/route.ts`)
- Thin adapter: parse (Zod) -> call module -> map result/error to RFC 9457 response. No business logic, no SQL.
- Export only HTTP method functions. Set `export const dynamic = 'force-dynamic'` (or rely on request API use) for anything user-specific; GET handlers are not cached by default in 16, do not assume otherwise.
- Read `await cookies()` / `await headers()` (async APIs). Return `Response`/`NextResponse` with explicit `Cache-Control`; authenticated responses `private, no-store`.
- Stream (SSE) only where `api-design-standards` says so; do not buffer.

## Caching (Cache Components)
- Opt in per function/component with `'use cache'`, plus `cacheLife(...)` and `cacheTag('catalog:<id>')`. Cache only public, user-independent data (catalog, content pages). Never cache anything derived from cookies, session, or per-user input.
- Invalidate from the write path with `revalidateTag(tag)` after the DB transaction commits, not before. Keep a tag naming scheme in one module.
- Dynamic request data (`cookies()`, `headers()`, `searchParams`) must sit outside cached scopes or under `<Suspense>`; wrap dynamic holes so the static shell can prerender.
- Verify with `next build` output (static/dynamic markers) when changing caching; a page accidentally dynamic is an SEO/perf regression.

## CSP, headers, proxy
- Per-request nonce generated in `proxy.ts` (`crypto.randomUUID()` base64), set in `Content-Security-Policy` request+response headers; Next applies it to its own scripts when the nonce is in the request CSP header. Nonce use makes pages dynamic; keep the policy `script-src 'self' 'nonce-…' 'strict-dynamic'`, no `unsafe-inline` scripts.
- Static security headers (HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`) in `next.config` `headers()` or Caddy, not duplicated in both.
- Proxy `matcher` must exclude `_next/static`, `_next/image`, and static files.

## instrumentation.ts
- `register()` runs once per server start: guard with `process.env.NEXT_RUNTIME === 'nodejs'`, then dynamically `import()` pg-boss start, pino init, env validation (fail fast on invalid env via Zod). Register SIGTERM handler for graceful shutdown (stop boss, `pool.end()`).
- Never run migrations here; migrations are an explicit deploy step.

## SEO/metadata
- Use `generateMetadata` (async, server) per page, canonical URLs absolute, `app/sitemap.ts`, `app/robots.ts`, JSON-LD as a server-rendered `<script type="application/ld+json">` with `<` escaped to `<`.
- `notFound()` for missing resources (real 404 status); never render a 200 "not found" page.

## Pitfalls
- `fetch` in Server Components is not memoised across requests; use the module layer plus `'use cache'` deliberately.
- Importing a client component into a server file is fine; the reverse (server-only into client) breaks the build or leaks code.
- `next/image` with remote/local media: set `images.formats` and explicit `sizes`; media is served from `/media` by Caddy, so use `unoptimized` or a loader consistently, decided once.
- Do not use `useEffect` data fetching for first paint; render on the server.
- Env: validate once in `src/server/env.ts`; do not scatter `process.env`.
