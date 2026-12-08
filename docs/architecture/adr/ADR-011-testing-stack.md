# ADR-011 — Vitest + PGlite, Playwright + axe, Lighthouse CI

- Status: Proposed · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept)

## Context
The brief requires unit, integration, E2E, functional, regression, security, accessibility, performance, responsive, and cross-browser testing. Agents run inside a sandbox: npm/PyPI/GitHub hosts only, localhost binding currently off, no Docker. Google Chrome is installed on the dev machine; Playwright browser downloads come from hosts outside the allowlist.

## Options
- Unit/integration: **Vitest 5** (fast, ESM/TS native, Node 26 supported) vs Jest 30 (slower ESM story) vs `node:test` (thin ecosystem).
- DB in tests: **PGlite in-process** vs Testcontainers (Docker) vs shared local PostgreSQL (port binding).
- E2E: **Playwright Test** (multi-engine, traces, `channel: 'chrome'` uses the installed Chrome) vs Cypress (heavier, binary download from a non-npm host).
- A11y: **@axe-core/playwright** in E2E. Perf: **Lighthouse CI** (`@lhci/cli`) with budgets.

## Decision
- **Vitest 5.1.2** for unit and integration. Integration tests call `src/server` modules and route handlers in-process (`handler(new Request(...))`) with a fresh **PGlite** database per test file (migrations applied once into a template snapshot, cloned per file). `TEST_DATABASE_URL=postgres://…` switches the same suite to real PostgreSQL (CI).
- **Playwright 1.65.2** for E2E/functional/responsive/visual review: locally `channel: 'chrome'` (system Chrome; no download); in CI Chromium, Firefox, WebKit + device profiles (iPhone, Pixel, iPad). Requires a running app → needs `allowLocalBinding` locally (see deployment-strategy §8) or runs in CI/by the owner.
- **@axe-core/playwright 4.14.1**: every E2E page visit asserts zero serious/critical violations.
- **Lighthouse CI 0.16.1** on key templates against the production build (budgets from NFR-04), CI only by default.
- Property-based tests with **fast-check** for money/rounding, promotions allocation, `normalizeAz`, `slugifyAz`, cursor encoding.
- Security: ZAP baseline (Docker, CI only) and authz matrix tests (integration).
- Load: **k6** run by the owner/CI against compose before go-live (M11).

## Consequences
- + Most of the suite (unit + integration + API contract) runs inside the sandbox today with no ports and no Docker.
- − Browser-based tests need local binding (owner decision) or CI; cross-engine (Firefox/WebKit) runs only in CI unless the owner allowlists Playwright download hosts.
- Details: `testing-strategy.md`.

## Revisit when
The sandbox gains Docker/ports permanently (Testcontainers becomes an option), or PGlite divergence causes flaky results.
