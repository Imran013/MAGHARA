---
name: typescript-strict-zod
description: TypeScript 6 strict configuration and Zod 4 schema conventions for MAĞARA - schemas as the single API contract, strict objects, transforms, error mapping to RFC 9457, branded types, zod-openapi 6 generation, and lint/tsconfig rules. Use when defining request/response schemas, shared types, tsconfig, or reviewing validation code.
---

# TypeScript strict + Zod 4 (MAĞARA)

Version scope: TypeScript 6.0.3, Zod 4.6.7, zod-openapi 6.0.3 (ADR-002, ADR-004). Docs: https://zod.dev (v4), https://www.typescriptlang.org/tsconfig, https://github.com/samchungy/zod-openapi. TS 7 is not supported yet by typescript-eslint; do not bump.

## tsconfig baseline
- `strict: true`, plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`, `isolatedModules`, `forceConsistentCasingInFileName`, `skipLibCheck: true`. Module settings must match Next 16 (`moduleResolution: bundler`, `jsx: preserve`); do not fight the generated Next defaults.
- No `any`. Use `unknown` at boundaries and narrow with Zod. `@ts-expect-error` with a reason only; no `@ts-ignore`. No non-null `!` outside tests.
- `import type` for types; path alias `@/*` -> `src/*` only.

## Zod 4 conventions
- Import `import { z } from 'zod'` (v4 API). Schemas are the contract: infer types with `z.infer`/`z.input`/`z.output`; never hand-write a parallel interface.
- Request bodies: `z.strictObject({...})` (reject unknown keys, avoid mass-assignment). Query/params: parse strings explicitly with `z.coerce` only where intended; prefer `z.string().regex(...)`/`z.uuid()`/`z.int()`/`z.iso.datetime()` top-level helpers (v4 style, not the deprecated chained string formats).
- Always bound input: `.min/.max` on strings and arrays, `.int().min().max()` for numbers; money as `z.int().nonnegative()` qəpik.
- Normalise at the edge with `.trim()`, `.transform()`/`z.pipe`; keep transforms pure and cheap. Azerbaijani text normalisation uses the shared helper, not ad hoc `toLowerCase()` (locale-sensitive `İ/ı`).
- Use `safeParse` in handlers; never `parse` and let a `ZodError` bubble to a 500.
- Discriminated unions: `z.discriminatedUnion('type', [...])`. Refinements for cross-field rules via `.check`/`.refine` with a stable `path` and `code`.
- Response schemas exist too and are used in tests (and optionally dev-mode assertion), so docs cannot drift from behaviour.
- Output never includes internal fields: build response DTOs explicitly (pick), do not return DB rows.

## Error mapping (RFC 9457)
- Single `zodToProblem(error)` helper: status 422 (or the status fixed in `api-contracts.md`), `type` URI per problem, `errors: [{ pointer: '/field/0', code, message }]` from `issue.path` (JSON Pointer) and `issue.code`. Messages from the `az` message catalogue, never raw Zod English text to users. Never echo the submitted value for sensitive fields (password, token).

## OpenAPI (zod-openapi 6)
- Attach metadata with `.meta({ id, description, example })` (component ids for reusable schemas); generate with `createDocument` in a script (`tsx scripts/openapi.ts`) that writes `openapi.json`; CI fails on a diff vs committed. Do not hand-edit the document.
- Keep only OpenAPI 3.1 features the generator supports; verify `z.strictObject` renders `additionalProperties: false`.

## Types hygiene
- Branded IDs (`type OrderId = string & { readonly __brand: 'OrderId' }`) for ids that could be swapped; brand via a Zod `.brand<'OrderId'>()` schema.
- Result pattern for expected failures in modules (`{ ok: true, value } | { ok: false, error }`) with an exhaustive `switch` + `never` check; throw only for bugs.
- Exhaustiveness helper `assertNever(x: never): never`.
- Env: one Zod schema in `src/server/env.ts`, parsed at startup, exported typed object.

## Pitfalls
- Zod 4 changed error customisation (`error` option, `z.treeifyError`/`z.prettifyError` instead of `.format()/.flatten()`); old v3 snippets from the web are wrong. Check https://zod.dev/v4/changelog when unsure.
- `z.coerce.boolean()` turns `"false"` into `true`; parse booleans explicitly.
- `z.coerce.date()` accepts odd inputs; prefer `z.iso.datetime()`.
- Large schemas with heavy transforms on hot paths cost CPU; benchmark before adding.
- Client bundles: import shared schemas from a client-safe file (no `server-only` imports); keep schemas in `src/contracts/` or equivalent.
