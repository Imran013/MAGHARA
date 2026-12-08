# ADR-004 — REST `/api/v1` over a service layer; Zod contracts; OpenAPI generated

- Status: Proposed · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept)

## Context
Storefront interactions (cart, checkout, builder), admin editors, payment webhooks, and later AI search need a stable contract that QA and security can test over HTTP and in-process. `api-design-standards` requires a single source-of-truth contract, RFC 9457 errors, cursor pagination, idempotency, versioning.

## Options
1. **REST JSON route handlers (`src/app/api/v1/**/route.ts`) calling `src/server` modules; Zod schemas as the contract; OpenAPI generated.**
2. Next.js Server Actions for mutations. Little boilerplate and built-in origin checks, but no stable public contract, hard to version/test over HTTP, hidden endpoint ids, mixes transport with UI.
3. tRPC. Strong typing, but TypeScript-client-only contract, no OpenAPI by default, awkward for webhooks and a future external consumer.
4. GraphQL. Flexible reads; unnecessary complexity and caching/authorization overhead for this scope.

## Decision
- REST JSON under `/api/v1`; URL versioning; health under `/api/health/*` (unversioned).
- **Contract source of truth:** Zod 4.6.7 schemas in `src/contracts/**` (request, response, error types) used by handlers for parsing and by client code for types. `npm run api:openapi` generates `docs/architecture/openapi.json` with zod-openapi 6.0.3; CI fails if the committed file is stale, and runs a breaking-change diff (oasdiff in CI) against `main`.
- JSON fields **camelCase**. IDs are opaque strings. Money as `{ "amountMinor": 12350, "currency": "AZN" }`.
- Validation failures → **422** with field `errors[]` (`pointer`, `code`, `message`); malformed JSON → 400. Unknown fields on writes rejected (`.strict()`).
- Errors: RFC 9457 `application/problem+json`, `type` = `<APP_ORIGIN>/problems/<slug>` (absolute URI built from config; the slug is the stable identifier clients branch on), plus `requestId`.
- Pagination: cursor (`limit`, `cursor` → `items`, `nextCursor`), default 24, max 100 (admin max 200). Cursors are base64url JSON signed with HMAC (`CURSOR_SECRET`).
- Idempotency: `Idempotency-Key` required on order placement, payment initiation, refunds; stored 24 h with request hash.
- Concurrency: admin `GET` returns `ETag` (row version); `PATCH`/`PUT` require `If-Match`, 412 on mismatch. `PATCH` = JSON Merge Patch semantics.
- Server Components read through `src/server` modules directly; they never call `/api/v1` over HTTP.

## Consequences
- + One mutation surface for authz, CSRF, rate limits, audit, idempotency; HTTP-testable and in-process testable (handlers are plain `(Request) => Response` functions).
- + OpenAPI available for QA, security review, and the future AI service.
- − More boilerplate than Server Actions; mitigated with a `defineRoute({ auth, permission, input, output, handler })` helper in `src/server/http/`.
- − Client forms need JS for submission (acceptable; a11y requirements are met with JS).

## Revisit when
A public third-party API or mobile app appears (then consider API keys/OAuth and a separate deployable).
