---
name: api-design-standards
description: Framework-agnostic HTTP API contract standards for MAĞARA - resource and URL conventions, status codes, RFC 9457 error format, validation, cursor pagination, filtering/sorting, idempotency keys, versioning, rate limiting, timeouts/retries, request tracing, and streaming responses for AI answers. Use when designing, implementing, documenting, or reviewing any API endpoint or service-to-service contract.
---

# API Design Standards

The API contract (OpenAPI document or equivalent chosen by ADR) is the source of truth. Contract change first, then implementation; frontend and backend work against the same contract.

## 1. Resources and URLs

- Plural nouns, lowercase, hyphen-separated: `/documents`, `/search-sessions/{id}`. Verbs only for non-CRUD actions that do not map to a resource: `POST /documents/{id}/reindex`.
- Nesting at most one level (`/collections/{id}/documents`); otherwise filter by query param.
- JSON field naming: pick one convention in an ADR (camelCase or snake_case) and never mix.
- Identifiers are opaque strings to clients.

## 2. Methods and status codes

| Situation | Code |
|---|---|
| Read success | 200 |
| Created (return resource + `Location`) | 201 |
| Accepted for async processing (return status URL) | 202 |
| Success, no body | 204 |
| Malformed/invalid input | 400 (syntax) / 422 (semantic validation) — choose and document one policy |
| Not authenticated | 401 |
| Authenticated but not allowed | 403 (or 404 to avoid revealing existence) |
| Not found | 404 |
| Conflict / version mismatch | 409 / 412 with `If-Match` |
| Rate limited | 429 + `Retry-After` |
| Server fault | 500; upstream failure 502/503/504 |

`GET`, `PUT`, `DELETE` are idempotent; `PATCH` semantics documented (JSON Merge Patch or JSON Patch).

## 3. Errors: RFC 9457 Problem Details

All errors use `Content-Type: application/problem+json`:

```json
{
  "type": "https://<docs-base>/errors/validation",
  "title": "Request validation failed",
  "status": 422,
  "detail": "query must be between 1 and 512 characters",
  "instance": "/search",
  "requestId": "<correlation id>",
  "errors": [{ "pointer": "/query", "message": "too long" }]
}
```

- `type` URIs are stable and documented; clients branch on `type`, never on `detail` text.
- Never leak stack traces, SQL, internal hostnames, or provider error bodies. Log them server-side with the request id.

## 4. Validation

- Validate at the boundary against the contract schema: types, required fields, lengths, enums, ranges. Reject unknown fields on write endpoints unless explicitly allowed.
- Set explicit maximums: body size, string lengths (including search query length), array sizes, page size.
- Authorization is checked per resource on every request (object-level), not only per route.

## 5. Collections

- Cursor pagination: request `?limit=<n>&cursor=<opaque>`; response `{ "items": [...], "nextCursor": "<opaque|null>" }`. Default and maximum `limit` documented. Cursors are opaque and tamper-safe (encoded/signed); they encode the sort key + id.
- Filtering via explicit params (`?status=active&lang=az`); sorting via `?sort=field,-other` with an allowlist of sortable fields.
- Total counts only when cheap or explicitly requested.

## 6. Idempotency and concurrency

- Non-idempotent `POST` operations with side effects accept an `Idempotency-Key` header; the server stores key + request fingerprint + response for a documented window and replays the response for retries. Same key with a different payload → 422/409.
- Optimistic concurrency for updates: `ETag` on read, `If-Match` on write, 412 on mismatch.

## 7. Versioning and change policy

- Additive changes (new optional fields, new endpoints) are non-breaking; clients must ignore unknown fields.
- Breaking changes (remove/rename field, change type or meaning, new required input, changed error `type`) require a new version (strategy — URL prefix or header — fixed by ADR) and a deprecation period announced with `Deprecation`/`Sunset` headers.
- Contract diffs are checked in CI for breaking changes.

## 8. Rate limiting, timeouts, retries

- Rate limits per user/API key/IP as appropriate; AI endpoints additionally limited by tokens/cost. Return 429 with `Retry-After`; publish limits in documentation.
- Every outbound call (DB, embedding, LLM, third-party) has a timeout shorter than the inbound request deadline.
- Retries only for idempotent operations or with idempotency keys; exponential backoff with jitter and a retry budget; never retry 4xx except 408/429.
- Circuit-break or degrade gracefully when a dependency fails (e.g. return lexical search results when the LLM is unavailable).

## 9. Tracing and observability

- Accept/propagate W3C Trace Context (`traceparent`); return a request id header on every response and include it in problem details.
- Structured logs per request: route template, status, latency, request id, user/tenant id (pseudonymous), never request bodies with personal data, tokens, or secrets.

## 10. Streaming AI responses

- Use a documented streaming mechanism (e.g. Server-Sent Events) with typed events: `metadata` (request id, sources), `delta` (text), `citation`, `error`, `done`.
- Errors after streaming starts are sent as an `error` event, not by changing the HTTP status.
- Support client cancellation; cancel upstream LLM calls when the client disconnects.
- Send retrieved sources/citations as structured data, not only embedded in text.

## 11. Review checklist

- [ ] Contract updated and reviewed before implementation; breaking-change check passes.
- [ ] Errors are RFC 9457 with stable `type`s; no internal detail leaked.
- [ ] Input limits and object-level authorization present.
- [ ] Collections use cursor pagination with max limit.
- [ ] Side-effecting POSTs support `Idempotency-Key`.
- [ ] Timeouts, retry policy, and rate limits defined for the endpoint and its dependencies.
- [ ] Request id propagated and logged; no secrets/PII in logs.
