# ADR-001 — Modular monolith on one Next.js app and one PostgreSQL database

- Status: Proposed · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept)

## Context
Commercial e-commerce site (storefront, admin, REST API, background work) for a single small business in Azerbaijan. Launch traffic is modest (assumed ≤ 20 req/s peak). The team is AI agents with strict file ownership; operational budget is zero until the owner approves hosting. A later AI-search phase must plug in cleanly.

## Options
1. **Modular monolith: one Next.js app (storefront + admin + API) + PostgreSQL.** One build, one deploy, one transaction boundary, shared types. Risk: module coupling — mitigated by lint-enforced module boundaries.
2. Separate frontend (Next.js) + backend service (NestJS/Fastify) + PostgreSQL. Clear process boundary, but two deployables, duplicated contracts/auth plumbing, network hop for every SSR read; no requirement needs it.
3. Headless commerce platform (Medusa, Saleor, Vendure) + custom storefront. Fast catalog/order basics, but the custom gift box builder, admin-configurable discovery, custom RBAC/audit and an Azerbaijani-localised admin would fight the platform; adds a second runtime or a heavy framework; upgrades follow a vendor roadmap.
4. Microservices. Rejected: no scaling or team-boundary need.

## Decision
Option 1. Single repository, single deployable Next.js application with:
- `src/app/**` — routes only (thin adapters).
- `src/server/<module>/` — business modules with a public `index.ts`; cross-module imports only through it (ESLint `no-restricted-imports`).
- One PostgreSQL database for business data, sessions, rate limits, and the job queue.
- Background jobs in the same process (ADR-008). Splitting into a dedicated worker container later = same image, different env.

## Consequences
- + Lowest operational cost; atomic transactions across catalog/stock/orders/audit; one test harness.
- + Modules can be extracted later if a real need appears (the AI search service is the most likely candidate).
- − Discipline needed on module boundaries; enforced by lint and code review.
- − Web and job workloads share CPU; image processing and job concurrency are bounded (ADR-008, ADR-009).

## Revisit when
Sustained load > 200 req/s, a second client (mobile app) needs an independently deployed API, or the AI phase needs separately scaled compute.
