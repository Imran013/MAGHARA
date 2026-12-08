# MAĞARA — Repository Structure

- Status: Proposed (MG-012, 2026-12-08). Single npm package at the repository root (no workspaces; ADR-001). The M0 scaffold task creates this layout.

## 1. Layout
```
.
├── .claude/                     agent team (unchanged)
├── .github/workflows/           ci.yml, deploy.yml (manual), codeql/security as added
├── docs/                        product/, architecture/ (+ openapi.json generated), design/, team/, runbooks/
├── docker/
│   ├── Caddyfile
│   └── backup/                  backup scripts used by the backup service
├── scripts/                     tsx/bash scripts: seed, reindex, openapi, ops/restore-drill.sh
├── public/                      static assets (favicons, robots handled by route)
├── src/
│   ├── app/                     Next.js routes only — thin adapters
│   │   ├── (store)/             storefront pages (Azerbaijani slugs from MG-013 IA)
│   │   ├── admin/               admin pages (noindex), own layout
│   │   ├── api/v1/**/route.ts   REST handlers (defineRoute helper)
│   │   ├── api/health/          live, ready
│   │   ├── sitemap.ts, robots.ts, not-found.tsx, error.tsx, layout.tsx
│   ├── components/
│   │   ├── ui/                  design-system primitives (React Aria based) + CSS Modules
│   │   ├── store/               storefront composites
│   │   └── admin/               admin composites (tables, editors)
│   ├── contracts/               Zod request/response schemas per resource (API source of truth)
│   ├── server/                  business modules (framework-agnostic; no next/* imports except in http/)
│   │   ├── http/                defineRoute, problem details, auth guards, csrf, rate-limit, idempotency
│   │   ├── config.ts            env validation (Zod), fail fast
│   │   ├── context.ts           Ctx type and factories (request, job, test)
│   │   ├── identity/  staff/  audit/
│   │   ├── catalog/  media/  inventory/  boxes/  discovery/  search/
│   │   ├── cart/  pricing/  promotions/  delivery/  checkout/  orders/  payments/
│   │   ├── customers/  content/  settings/  analytics/  notifications/  jobs/
│   │   └── shared/              money, normalizeAz, slugifyAz, ids, time, errors
│   ├── db/
│   │   ├── schema/              Drizzle table definitions (owned by DBA)
│   │   ├── migrations/          generated + reviewed SQL (owned by DBA)
│   │   ├── client.ts            pg / PGlite driver factory by DATABASE_URL scheme
│   │   └── seed/                demo seed (is_demo, [DEMO] names)
│   ├── messages/az.json         UI strings
│   ├── styles/                  tokens.css (copy of docs/design/tokens.css), globals.css
│   ├── instrumentation.ts       pg-boss start/stop (Node runtime only)
│   └── proxy.ts                 CSP nonce, request id, coarse /admin cookie gate
├── tests/
│   ├── integration/             module + handler tests (PGlite or TEST_DATABASE_URL)
│   ├── e2e/                     Playwright specs, fixtures, axe helper
│   ├── perf/                    lighthouserc.json, k6 scripts
│   └── helpers/                 test Ctx, factories, PGlite template
├── Dockerfile  compose.yaml  compose.dev.yaml  .dockerignore
├── .env.example  .nvmrc  .npmrc (save-exact only)  package.json  package-lock.json
├── tsconfig.json  eslint.config.mjs  prettier.config.mjs  vitest.config.ts  playwright.config.ts  drizzle.config.ts  next.config.ts
└── HANDOFF.md  CLAUDE.md  README.md
```
Unit tests sit next to the code as `*.test.ts` (in `src/server/**`, `src/components/**`).

## 2. Ownership map (for task `owned_paths`)
| Path | Primary owner |
|---|---|
| `src/db/schema/**`, `src/db/migrations/**`, `src/db/seed/**` | database-administrator |
| `src/server/**`, `src/contracts/**`, `src/app/api/**`, `src/instrumentation.ts` | backend-engineer |
| `src/app/(store)/**`, `src/app/admin/**`, `src/components/**`, `src/styles/**`, `src/messages/**`, `src/proxy.ts` (headers part reviewed by security) | frontend-engineer |
| `Dockerfile`, `compose*.yaml`, `docker/**`, `.github/**`, `scripts/ops/**` | devops-engineer |
| `tests/e2e/**`, `tests/perf/**` | qa-engineer |
| `docs/architecture/**` | software-architect; `docs/design/**` ui-ux-designer; `docs/runbooks/**` documentation-agent |

Tasks touching both a module and its pages are split by path or sequenced by the Team Lead.

## 3. Boundary rules (enforced by ESLint `no-restricted-imports` + review)
1. `src/app/**` and `src/components/**` import server code only via `@/server/<module>` (the module `index.ts`), never deep paths.
2. `src/server/<a>/**` imports another module only via `@/server/<b>`; no cycles (checked by a small test using the TypeScript compiler API or `madge` in CI).
3. `src/server/**` (except `http/`) does not import `next/*` or React.
4. `src/components/**` client components never import `src/server/**` or `src/db/**` (`server-only` package marks server modules).
5. Only `src/db/**` and `src/server/**` import Drizzle.
6. Only `src/server/search/` touches `search_text`/`search_vector`; only `src/server/pricing/` performs money arithmetic; only `src/server/orders/state-machine.ts` writes statuses.

## 4. Path aliases and scripts
- Alias `@/*` → `src/*` (tsconfig + Next).
- npm scripts (names fixed for all agents): `dev`, `build`, `start`, `lint`, `format`, `format:check`, `typecheck`, `test` (unit + integration on PGlite), `test:pg` (integration on `TEST_DATABASE_URL`), `test:e2e`, `test:a11y`, `test:perf`, `db:generate`, `db:migrate`, `db:seed`, `search:reindex`, `api:openapi`, `api:check`.
