# MAĞARA — Testing Strategy

- Status: Accepted with ADR-011; updated 2026-12-08 by MG-025 (security-architecture test cases for ADR-016…ADR-020). Tooling decided in ADR-011. Security test detail per requirement: `docs/security/verification-checklist.md`. Owners: implementers write unit/integration tests with their code (TDD); qa-engineer owns E2E, a11y, perf, cross-browser suites and independent verification.

## 1. Test levels

| Level | Tool | Scope | Runs where | Gate |
|---|---|---|---|---|
| Static | `tsc --noEmit`, ESLint (incl. jsx-a11y, boundary rules), Prettier check | all code | sandbox, CI | every PR |
| Unit | Vitest 5.1.2 (+ fast-check 4.11.0) | pure logic: money, pricing, promotions allocation, state machine, normalizeAz/slugifyAz, cursor codec, permission checks | sandbox, CI | every PR |
| Component | Vitest + @testing-library/react 16.3.3 + happy-dom 21.0.4 | interactive client components (builder, discovery stepper, cart line, admin forms) incl. keyboard behaviour | sandbox, CI | every PR |
| Integration (in-process) | Vitest + PGlite 0.6.2 | `src/server` modules with a real schema; route handlers invoked as functions (`await POST(new Request(...))`); authz matrix; RFC 9457 shapes; CSRF/origin; idempotency; rate limits; webhooks with signed fixtures | sandbox, CI | every PR |
| Integration (PostgreSQL) | same suite with `TEST_DATABASE_URL` against `postgres:18` service | authoritative engine run + concurrency suite (parallel checkouts for last unit, coupon limit races, pg-boss jobs, `SKIP LOCKED`) | CI only (or owner via compose) | every PR |
| Migration | Vitest | empty DB → head; head schema equals Drizzle snapshot; seed refuses production | sandbox, CI | every PR |
| Contract | `npm run api:check` | generated `openapi.json` committed and up to date; breaking-change diff vs `main` (oasdiff in CI) | CI | every PR |
| E2E / functional | Playwright 1.65.2 | critical journeys: browse → PDP → cart → checkout → sandbox approve/decline → order status; discovery; search; box builder; register/login/reset; account orders; admin: login+2FA, product create/publish, inventory adjust, order transitions, promotion create, content edit, role restriction | local with system Chrome (`channel: 'chrome'`) once local binding is allowed; CI: system Chrome (preinstalled on ubuntu-24.04) | PR (smoke subset), main (full) |
| Cross-browser / responsive | Playwright projects: Chromium, Firefox, WebKit; devices iPhone 15, Pixel 8, iPad; widths 320/768/1024/1440 | E2E smoke + layout assertions + screenshots for design review | CI | main + release |
| Accessibility | @axe-core/playwright 4.14.1 inside every E2E page visit; manual keyboard + VoiceOver checklist per milestone | WCAG 2.2 AA | CI + manual | zero serious/critical |
| Performance | Lighthouse CI 0.16.1 on production build (home, category, PDP, search, cart); k6 load test at 20 req/s (M11) | NFR-04 budgets | CI (LHCI), owner/CI (k6) | main + release |
| Security | gitleaks (secret scan), `npm audit --audit-level=high`, OSV-Scanner, Trivy image scan, CodeQL (if GitHub), OWASP ZAP baseline against compose; authz and abuse tests in integration | OWASP Top 10, ASVS L2 items | CI | PR (scans), release (ZAP) |
| Visual design review | Playwright screenshots + ui-ux-designer review in a real browser | desktop/tablet/mobile | per UI milestone | designer sign-off |
| Backup/restore | `scripts/ops/restore-drill.sh` | dump → restore → smoke | owner/host | before go-live, monthly |

## 2. Test data
- Factories in `tests/helpers/factories.ts` build valid entities; no shared mutable fixtures.
- PGlite template DB migrated once per run, cloned per test file (`PGlite.clone()` or dump/load) → isolation without per-test migrations.
- Seed data for manual/E2E runs is the demo seed (`is_demo`, `[DEMO]` names). No real customer data anywhere in tests.
- No staff account with a known password exists in any seed (ADR-018). Integration and E2E tests create staff through module functions or a test fixture that runs only with `APP_ENV=test`. The fixture generates the TOTP secret, and the test computes codes from it.
- E2E runs against two origins (`APP_ORIGIN`, `ADMIN_ORIGIN` = `admin.localhost`). Playwright projects use separate storage states for customer and staff.
- Time is injected via `Ctx.now` (no `Date.now()` in modules) so expiry/promotion windows are deterministic.
- Payment flows use the sandbox adapter and signed webhook fixtures; no external network in tests.

## 3. Coverage and quality targets
- `src/server/**`: ≥ 80 % lines, ≥ 90 % for `pricing`, `promotions`, `orders/state-machine`, `identity`, `payments`.
- Every bugfix adds a regression test named after the lesson (`LES-NNN`) per `maghara-lessons-protocol`.
- Flaky tests are quarantined with a task, never silently retried.

## 4. Mandatory test cases (non-exhaustive, from requirements)
- Client-supplied price/total/discount fields are ignored (integration).
- Customer A cannot read/modify customer B's order, address, or cart (authz matrix generated from the route list).
- Every admin route rejects a staff user lacking its permission (generated test).
- Oversell: 50 concurrent orders for the last unit → exactly 1 succeeds (PostgreSQL CI).
- Webhook: bad signature 401; duplicate event no-op; amount mismatch → `failed_verification`; out-of-order `failed` after `paid` ignored.
- Sandbox payments refused when `APP_ENV=production`, with no override (ADR-019); allowed in `development`, `test`, `staging`.
- Admin origin isolation (ADR-016):
  - Admin pages and `/api/v1/admin/**` → 404 on the storefront host; storefront paths → 404 on the admin host; unknown `Host` → 404.
  - An admin mutation with `Origin: APP_ORIGIN` → 403; `Sec-Fetch-Site: same-site` → 403.
  - The staff cookie is never set by a storefront-host response.
- Late payment (ADR-017):
  - A verified `paid` for an `expired`/`cancelled`/`failed` attempt → payment `paid`, order unchanged and flagged `late_payment`, outcome `late_success`, alert log; no stock or promotion change.
  - A second `paid` for a paid order → `duplicate_payment`.
  - Reinstate re-reserves stock all-or-nothing (409 when short).
  - The expiry job confirms instead of expiring when `fetchStatus` reports paid.
- Staff lifecycle (ADR-018):
  - `staff:bootstrap` refuses when an active Owner exists, and its invite works once.
  - `staff:recover` clears TOTP, revokes sessions and audits.
  - Staff password reset without a TOTP/recovery code fails when TOTP is enrolled.
  - Step-up routes return 401 `two-factor-required` after 10 min.
  - Owner role permissions cannot be edited.
  - Disabling the last Owner with 2FA is refused.
- Order access (ADR-019):
  - `__Host-mg_oa` grants only its own order; a `lookup` token returns only the masked view and expires after 1 h.
  - No order-access token ever appears in a URL, response body or log line.
- Lockout and enumeration (ADR-019): lock keyed by email hash is identical for unknown and existing emails (status, body, cookies, timing ≤ 50 ms median delta).
- Email-link tokens: GET of the link page consumes nothing; POST consumes the token once; a token of another purpose → rejected.
- Media keys: keys outside the ADR-020 regex are rejected by `MediaStorage` and by the dev route handler; no original upload is written.
- pg-boss (CI PostgreSQL job): the app processes jobs as `mg_app` without `CREATE` on any schema (ADR-020 spike gate).
- Promotions: line discounts sum to order discount; totals never negative (property-based).
- `normalizeAz`: idempotent; `İ/I/ı/i` handling; ASCII output for `slugifyAz` (property-based).
- Seed refuses production; analytics excludes `is_test` and demo orders by default.

## 5. CI pipeline (GitHub Actions, `ci.yml`)
1. `static`: `npm ci` → format:check, lint, typecheck, gitleaks.
2. `test`: unit + component + integration on PGlite (`npm test`), coverage report.
3. `test-pg`: service `postgres:18` → `npm run db:migrate` → `npm run test:pg` (incl. concurrency suite).
4. `contract`: `npm run api:check` + oasdiff vs `main`.
5. `build`: `next build`; Docker build of **both** targets (`runtime`, `migrate`) tagged with SHA; the `migrate` image runs `db:migrate` once against the `postgres:18` service (smoke: migrations apply from empty).
6. `scan`: `npm audit --audit-level=high`, OSV-Scanner, Trivy (both images, fail on high/critical with fix available), SBOM per image (Syft/Trivy).
7. `e2e`: `npm run test:e2e` (self-contained: scratch PGlite, production build, system Chrome, axe inside the specs; MG-091) → upload traces/screenshots. Cross-browser projects are a later addition.
8. `perf` (main): LHCI against the built app with budgets.
Actions pinned by full commit SHA; no deployment secrets in PR workflows.

## 6. What runs inside the Claude Code sandbox today
Static, unit, component, in-process integration (PGlite), migration, and contract generation — **no ports, no Docker, no extra hosts needed**. E2E/a11y/LHCI need `allowLocalBinding` (system Chrome) and, for Firefox/WebKit, Playwright download hosts; the PostgreSQL concurrency suite needs Docker or a reachable PostgreSQL (CI or owner). See `deployment-strategy.md` §8.

## Admin E2E (MG-090, local)

- `npm run test:e2e` runs Playwright (system Chrome, no browser download) against a production build on `http://admin.localhost:3100` (`*.localhost` needs no hosts entry). The webServer command first runs `scripts/e2e/setup.ts`, which recreates `<os tmp>/maghara-e2e`, migrates and seeds a scratch PGlite database, and creates an Owner, a Support user and a Manager ("signer") with test passwords and generated TOTP secrets (`state.json`, mode 0600). The test environment lives only in `scripts/e2e/env.ts`; `.env` and real data directories are never read.
- A `setup` project signs in once per role (password + TOTP computed in the test) and saves `tests/e2e/.auth/*.json` (gitignored). A TOTP step is single-use per account, so interactive sign-in specs use the separate `signer` account. Each context sends its own `X-Forwarded-For` (loopback is the only trusted proxy in the test env) so the 5/min/IP auth limit does not couple tests.
- Specs: `tests/e2e/admin/admin.spec.ts` (sign-in, permission-filtered nav and forbidden state, users/roles/audit screens, audit drawer, invite dialog focus trap and Escape, axe WCAG 2.1 A/AA on every screen and open dialog). Axe allow-list: `AXE_ALLOW` in `tests/e2e/helpers.ts`, currently empty (zero violations).
- CI wiring (Chromium, traces upload) is a separate task.
