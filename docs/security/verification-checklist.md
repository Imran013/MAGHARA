# MAĞARA — Security Verification Checklist (per milestone)

- Status: Proposed (MG-016, 2026-12-08). Author: security-engineer. Requirements: [security-requirements.md](security-requirements.md). Threats: [threat-model.md](threat-model.md).
- Who runs it: the milestone verifier named in `backlog.md` (security-engineer for M1, M5, M6, M11; qa-engineer/code-reviewer otherwise, escalating any FAIL in a SEC item to security-engineer).
- How: each check names its method — `int` (Vitest in-process handler/module test, PGlite), `int-pg` (CI on PostgreSQL 18), `e2e` (Playwright), `cfg` (file/config inspection), `ci` (pipeline evidence), `manual`. Automated checks must exist as named tests in the repo; the verifier confirms they exist, assert the stated result, and pass. A check without a test is a FAIL unless it is marked `manual`/`cfg`.
- Notation: `→` expected result. "Rejected" = no state change, no DB write except rate-limit counters/security logs. `O` = `Origin: <APP_ORIGIN>` + `Content-Type: application/json` unless stated.
- Every later milestone re-runs the automated checks of earlier ones (they are part of CI).

## Shared fixtures for negative tests
- Accounts: customer A, customer B (each with an address, a cart, a paid order), guest order G (email `g@example.test`), staff users per seeded role (Owner, Manager, Catalog editor, Order operator, Support), staff `S-no2fa` (password only), staff `S-disabled`.
- Evil origin `https://evil.example`; canary secret values in CI env; a markdown/XSS payload corpus (below); malicious image set (below); signed and unsigned webhook fixtures for the sandbox provider.
- **XSS corpus:** `<script>alert(1)</script>`, `"><img src=x onerror=alert(1)>`, `</script><script>alert(1)</script>`, `javascript:alert(1)`, `JaVaScRiPt:alert(1)`, `java&#x09;script:alert(1)`, `data:text/html,<script>alert(1)</script>`, `vbscript:msgbox(1)`, `//evil.example`, `/\evil.example`, `[x](javascript:alert(1))`, `![x](https://evil.example/p.png)`, `<a href="x" onclick="alert(1)">`, ` `/` `, `{{7*7}}`, a string with U+202E (bidi override).
- **Image set:** valid JPEG/PNG/WebP with EXIF GPS; SVG with `<script>`; HTML file renamed `.jpg`; JPEG header + appended HTML (polyglot); PNG declaring 30000×30000 (pixel flood); animated WebP with 500 frames; 11 MB JPEG; GIF; HEIC; zero-byte file; filename `../../etc/passwd.jpg` and `a"><svg onload=alert(1)>.png`.

---

## M0 — Foundation
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M0-01 | 01 | int | Start config with `TOTP_ENC_KEY` of 16 bytes → exits non-zero; output lists `TOTP_ENC_KEY` and contains no value. With `APP_ENV=production` and `CURSOR_SECRET` equal to the `.env.example` placeholder → exits non-zero. |
| VC-M0-02 | 02, 04 | cfg, ci | `.env.example` lists every key with placeholders only; secret inventory in threat-model §4 matches `config.ts` keys; gitleaks job present and failing on a seeded fake key in a test branch (evidence: CI run link or local run log). `.gitignore`/`.dockerignore` contain the required entries. |
| VC-M0-03 | 03 | ci | Build with canary secrets → no canary string in `.next/static/**` or prerendered HTML/RSC. Importing a `src/server` module from a `'use client'` file fails the build (`server-only`). |
| VC-M0-04 | 05 | int | `APP_ENV=production` + `MAIL_TRANSPORT=file` → startup fails. `APP_ENV=production` + `APP_ORIGIN=http://…` → fails. `npm run db:seed` with `APP_ENV=production` → refuses, exit non-zero. Dev media route with `APP_ENV=production` → 404. |
| VC-M0-05 | 07 | int | Two requests to `/` → two different nonces (≥ 22 base64 chars); CSP contains `script-src 'self' 'nonce-…' 'strict-dynamic'`, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`; does **not** contain `'unsafe-inline'` or `'unsafe-eval'` in `script-src`, nor any non-self host. Every `<script>` in the HTML carries the nonce. API JSON response has `default-src 'none'`. |
| VC-M0-06 | 08 | int | Page and API responses: `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` (camera/microphone/geolocation/payment denied), COOP on pages, CORP on `/api/**`; no `X-Powered-By`. HSTS present when `APP_ENV=production` (test config). |
| VC-M0-07 | 09 | int | On a sample mutation route (e.g. a test-only POST in M0, then every real route from M1): (a) no `Origin` → 403 `csrf-rejected`; (b) `Origin: https://evil.example` → 403; (c) `Origin: null` → 403; (d) correct Origin + `Content-Type: text/plain` → 403; (e) correct Origin + `application/x-www-form-urlencoded` → 403; (f) multipart on a non-upload route → 403; (g) `Sec-Fetch-Site: cross-site` with correct Origin → 403; (h) valid request → 2xx. In all rejected cases the handler body and DB are untouched (spy/assert no writes). Webhook route exempt (checked in M6). |
| VC-M0-08 | 10 | int | `OPTIONS /api/v1/<route>` with `Origin: https://evil.example` and `Access-Control-Request-Method: POST` → no `Access-Control-Allow-*` header. |
| VC-M0-09 | 11 | int, cfg | 65 KB JSON body → 413 before parsing; body with nesting depth 21 → 400/422; `Content-Length` lying (small header, big stream) → 413. Caddyfile has `request_body max_size` 64KB and 10MB for the media route. |
| VC-M0-10 | 12 | int, cfg | Request with `X-Forwarded-For: 1.2.3.4` from a peer outside `TRUSTED_PROXY_CIDRS` → logged/rate-limited IP is the peer, not 1.2.3.4. `X-Forwarded-Host: evil.example` on any route that builds a URL → URL uses `APP_ORIGIN`. Caddyfile strips `x-middleware-subrequest` (request with `x-middleware-subrequest: middleware` to `/admin` still hits the gate/guard). |
| VC-M0-11 | 13 | int | Route that throws `new Error('SELECT secret FROM x at /app/src/…')` → 500 `application/problem+json` with `type …/internal`, `requestId`, and **none** of: the message, `SELECT`, `/app/`, `node_modules`, a stack line. An exception thrown inside the auth guard → request denied (401/403/500), handler not executed. |
| VC-M0-12 | 14 | int | `/api/health/ready` body is exactly `{"status":"ok"}` or `{"status":"unavailable"}` with `Cache-Control: no-store`. |
| VC-M0-13 | 15, 18, 19, 88 | ci | Lint fails on fixtures using: `'use server'`, `eval`, `new Function`, `child_process`, `sql.raw(` outside the allowlist, `dangerouslySetInnerHTML` outside `renderMarkdown`/`jsonLdScript`. `next.config` has empty `images.remotePatterns` and `poweredByHeader: false`. |
| VC-M0-14 | 16, 17 | int | Shared validation helper: unknown field → 422 with pointer; string over max → 422; `quantity: 1.5`, `"1"`, `-1`, `1e9` → 422; `__proto__` key in body → 422 (strict) and `({}).polluted` stays undefined; NFC + control/bidi stripping unit-tested. |
| VC-M0-15 | 19 | unit | `jsonLdScript({ name: '</script><script>alert(1)</script>' })` output contains no `</script` and no `<`; U+2028/2029 escaped; parses back to the same object. |
| VC-M0-16 | 52 | int | Capture pino output during a request whose body has `password`, `token`, `email`, `phone` canaries and a query string `?t=CANARY` → no canary appears in any log line; route logged as template; email appears only as an HMAC pseudonym. A 10 KB user string is truncated to ≤ 200 chars in logs. |
| VC-M0-17 | 85, 86, 87 | ci, cfg | `.npmrc` has `save-exact=true` and `ignore-scripts=true` and no credentials; lockfile-lint passes (all `resolved` on `https://registry.npmjs.org/`, integrity present); `npm audit signatures` step present; `npm audit --audit-level=high` and OSV-Scanner steps fail the build on a known-vulnerable fixture; every `uses:` in `.github/workflows/*` is pinned by 40-char SHA; top-level `permissions: contents: read`; no `pull_request_target`; deploy workflow is `workflow_dispatch` with an environment. `docs/security/exceptions.md` exists (may be empty). |
| VC-M0-18 | 89 | cfg, manual (owner runs compose) | Dockerfile: digest-pinned base, `USER 10001`, no `.env`/`.git` copied. compose: app `read_only: true`, tmpfs `/tmp`, `cap_drop: [ALL]`, `no-new-privileges:true`, resource limits, no `/var/run/docker.sock`, only `caddy` has `ports:`, `db` has none. `docker run --rm <image> sh -c 'ls -a /app; id -u'` (owner) → no `.git`, `.env*`, `tests`; uid 10001. Image scan job fails on high/critical with fix. |
| VC-M0-19 | 90 | int-pg, cfg | CI creates `mg_owner`, `mg_app`, `mg_readonly`; as `mg_app`: `CREATE TABLE public.x(i int)` → permission denied; `UPDATE audit_log …`/`DELETE`/`TRUNCATE` → denied (once the table exists, M1). App `DATABASE_URL` and `MIGRATION_DATABASE_URL` are different roles in compose. pg-boss decision (G-10) recorded and implemented. |
| VC-M0-20 | 82 | doc | Data classification (threat-model §4) accepted by the Team Lead; DBA personal-data list updated (G-14). |

## M1 — Identity and admin shell (verifier: security-engineer)
**Customer auth**
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M1-01 | 23 | int | Register with password of 9 chars → 422; 10 chars → ok; 129 chars → 422; `password123456` (in list) → 422; password equal to the email local part or containing `magara` → 422; a 64-char passphrase with emoji and spaces → ok and later login with the exact same string works; the same string with trailing space removed → login fails (no trimming/truncation). |
| VC-M1-02 | 24 | int | Stored hash starts `$argon2id$v=19$m=19456,t=2,p=1` (or higher per config); after raising config `m`, a successful login rewrites the hash. 10 parallel logins with hashing cap 4 → some 503 with `Retry-After`, none hang > deadline. |
| VC-M1-03 | 25 | int | For an existing email E1 and an unknown email E2: `POST /auth/login` wrong password → identical status, body (minus `requestId`), headers, no cookie. `POST /auth/register` E1 → same 202/body as E2; an "account exists" email is queued for E1 only. `POST /auth/password-reset` E1 vs E2 → identical. 50 trials each: median latency difference ≤ 50 ms. |
| VC-M1-04 | 25, 26 | int | 5 wrong passwords for E2 (no account) → 6th returns the same lockout problem (`account-locked`, minutes) as for E1. 11 logins/min from one IP → 429. During the E1 lock: reset request accepted, completing the reset clears the lock and login succeeds. |
| VC-M1-05 | 27, 29, 30 | int | Reset token: used twice → second rejected; after 61 min → rejected; email-verify token submitted to the reset endpoint → rejected; a second reset request invalidates the first token; completing reset revokes all of A's sessions (old cookie → 401) and does not set a session cookie. Token sent as a query parameter (`GET …?t=`) does nothing; only POST body consumption works. Token page response has `Referrer-Policy: no-referrer` and `Cache-Control: no-store`. |
| VC-M1-06 | 22 | unit | Email render with name `Eve\r\nBcc: x@evil.example` → subject/headers contain no CR/LF; HTML part escapes `<script>`; reset link host equals `APP_ORIGIN` even when the request had `Host: evil.example`. |

**Sessions and cookies**
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M1-07 | 32, 33 | int | Login `Set-Cookie`: name `__Host-mg_session`, `Secure`, `HttpOnly`, `Path=/`, `SameSite=Lax`, no `Domain`, `Max-Age` = expiry. Staff: `__Host-mg_staff`, `SameSite=Strict`. DB row holds 32-byte `token_hash` ≠ cookie value; cookie value decodes to 32 bytes. |
| VC-M1-08 | 35 | int | Send a request with an attacker-chosen `__Host-mg_session=AAAA…` then log in → the issued token differs and `AAAA…` is not valid. After logout, replay of the old cookie → 401. |
| VC-M1-09 | 34 | int | (clock injected via `Ctx.now`) customer: idle 31 d → 401; active every day for 91 d → 401 at day 90 (absolute). Staff: idle 31 min → 401; activity every 10 min → 401 at 12 h even after "extend". `last_seen_at` updated at most once per minute under 100 requests. |
| VC-M1-10 | 47 | int | Customer cookie value sent as `__Host-mg_staff` to `/api/v1/admin/auth/me` → 401; staff cookie value as `__Host-mg_session` on `/api/v1/account` → 401. Same email registered in both realms → independent accounts. |
| VC-M1-11 | 37 | int, e2e | `/api/v1/account` and `/api/v1/admin/**` responses: `Cache-Control: private, no-store`. After logout (server unreachable simulated), client cart badge/account data cleared. |

**Staff auth, TOTP, lifecycle**
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M1-12 | 38 | int | Staff login with unknown email, wrong password, `invited` and `disabled` accounts → identical generic response. 5 failures → lock 15 min + audit `staff.login.locked`; Owner unlock requires step-up and is audited. |
| VC-M1-13 | 34, 43 | int | After the password step only (partial session): every `/api/v1/admin/**` route except TOTP/enrol/recovery → 401 `two-factor-required`; partial session after 5 min → 401. `S-no2fa` must complete enrolment before any admin access. |
| VC-M1-14 | 39 | int | Valid code accepted once; the same code again (same 30 s step) → rejected; code from step −2 → rejected; step −1/+1 accepted. 5 wrong codes → partial session revoked. DB `totp_secret_enc` decrypts only with the right key and AAD (swapping the blob to another staff row → decrypt fails). No outbound request during enrolment (QR rendered locally). |
| VC-M1-15 | 40 | int | 10 codes shown once; each works once (second use → rejected); regenerate → old codes all rejected; use writes audit + notification job. Code entropy per SEC-40 matches the storage choice. |
| VC-M1-16 | 41 | int, cfg | `staff:bootstrap` with an active Owner present → refuses. Seed files contain no staff with passwords (grep `password` in `src/db/seed/**`). Invite: accepted twice → second rejected; after 72 h → rejected; accept with a different email than invited → rejected; acceptance without completing TOTP → account stays without admin access. Staff password reset without TOTP → rejected. Disable staff → their next request (any session) 401. 2FA reset → all sessions revoked, audit row. |
| VC-M1-17 | 36 | int | Staff with 3 sessions logs in a 4th time → oldest session 401. "Sessiyaları bağla" by `staff.manage` revokes all sessions of the target. |
| VC-M1-18 | 42 | int | Generated test: every route on the SEC-42 list declares `stepUp: true` (role create/edit/assign, staff invite/disable/unlock/reset-2FA, every `settings.write` route; refunds, payment resolve and customer export when they exist). With `two_factor_verified_at` 11 min ago → 401 `two-factor-required`; after `POST /admin/auth/step-up` with a valid TOTP or recovery code → allowed; the session token is unchanged; 5 wrong step-up codes → lock-counted, audit row. |
| VC-M1-19 | 21 | unit, int | Login with `returnTo` = `//evil.example`, `/\evil.example`, `https://evil.example`, `%2F%2Fevil.example`, `javascript:alert(1)` → redirect to the default page; `/hesab/sifarisler` → kept. |

**Authorization and audit**
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M1-20 | 43 | int | Generated test lists every `src/app/api/v1/admin/**/route.ts` method and every `src/app/admin/**/page.tsx`/`layout.tsx`; a fixture route without a declared permission makes the test fail. For each admin route × each seeded role: expected 200/403 per `api-contracts.md` §4 (matrix snapshot reviewed by security-engineer); unauthenticated → 401. Removing a permission from a role → the next request of a logged-in user with that role → 403 (no re-login). 403s produce audit/security log entries. |
| VC-M1-20b | 44 | int | Call admin module functions directly (as a Server Component would) with a `Ctx.actor` lacking the permission → the module throws `forbidden`; an admin page whose loader omits the guard is caught by the VC-M1-20 enumeration. Jobs run with an explicit `system` actor and cannot be invoked with a customer actor. |
| VC-M1-21 | 45 | int, int-pg | Catalog editor granted `staff.manage` in a custom role (test setup) tries to: create a role with `payments.refund` (not held) → 403; assign the Owner role to self → 403; change own role → 403; edit the Owner role or its permissions via API → rejected; direct SQL `INSERT INTO staff_role_permissions` for the Owner role and `UPDATE staff_roles` of the Owner row → trigger error. Owner effective permissions equal the full code catalog (a newly added permission constant is granted without a migration). Disable the last active Owner → 409 (DB trigger). Two Owners, only one with TOTP: disabling/demoting/2FA-resetting the one with TOTP → refused by the app rule; disabling the one without TOTP → allowed. |
| VC-M1-22 | 49, 50 | int | Every admin mutation in the M1 surface writes exactly one `audit_log` row in the same transaction (force the audit insert to fail → business change rolled back). Rows for login success/failure/lock, TOTP failure, recovery-code use, role change, staff invite/disable, 403 denial exist with actor, permission, action, entity, request id, IP. `before`/`after` of a staff update never contain `password_hash`, `totp_secret_enc`, token hashes (grep the JSON). |
| VC-M1-23 | 51 | int, int-pg | As `mg_app` on PostgreSQL: `UPDATE audit_log SET action='x'` → permission denied; as table owner (PGlite superuser) → trigger error `55000`; `TRUNCATE audit_log` → error. CI grants test lists no `UPDATE/DELETE/TRUNCATE` for `mg_app` on append-only tables. |
| VC-M1-24 | 48 | int, cfg, e2e | Host gate (ADR-016): storefront host `GET /admin`, `/api/v1/admin/auth/me` → 404; admin host `GET /`→ redirect `/admin`, `GET /hesab`, `/api/v1/cart` → 404; `Host: evil.example` → 404. Admin mutation with `Origin: APP_ORIGIN` → 403; with `ADMIN_ORIGIN` + `Sec-Fetch-Site: same-site` → 403. No storefront-host response sets `__Host-mg_staff`; no admin-host response sets customer/cart/order-access cookies. Admin host responses carry `X-Robots-Tag: noindex, nofollow`; `/robots.txt` on the admin host disallows all. Staff invite/reset emails link to `ADMIN_ORIGIN`. Caddyfile has both site blocks with the path allowlists. |
| VC-M1-25 | 54 | int | Auth limits per `api-contracts.md` §3 + SEC-54 hit → 429 with `Retry-After`; with the limiter's DB failing (injected) → auth routes 503 (fail closed), public GET still served. |
| VC-M1-26 | 84 | int | Session row stores `ip_prefix` `203.0.113.0/24` for client `203.0.113.77`; audit row stores the full IP. |
| VC-M1-27 | 17 | e2e | Logged in as staff, fetch every admin page HTML/RSC payload and as customer every account page → no `argon2id`, `totp`, `token_hash`, `password` keys or values. |

## M2 — Catalog
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M2-01 | 59 | int | Image set: valid JPEG/PNG/WebP → 201 with variants; SVG, GIF, HEIC, HTML-as-`.jpg`, zero-byte → 422; polyglot JPEG+HTML → accepted only as re-encoded output whose bytes contain no `<html`/`<script`; 30000×30000 PNG → 422 (pixel limit) within 2 s; 500-frame animated WebP → 422; 11 MB → 413 (Caddy in compose; handler in int). Output variants have no EXIF (sharp `metadata()` shows no `exif`/GPS). Two parallel uploads + a third → the third waits/queues, none exceeds 20 s. |
| VC-M2-02 | 60 | int, cfg | Storage key matches `media/<hex>/<uuid>-<w>.(avif|webp|jpg)`; filename `../../etc/passwd.jpg` does not appear in any path; `a"><svg onload=…>.png` stored (if at all) as escaped label. Dev handler: `GET /media/..%2F..%2Fetc%2Fpasswd` → 404. Caddyfile: `/media/*` with `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, no `browse`, only allowed extensions. Volume mount options `noexec,nosuid,nodev`. Upload without `media.write` → 403; without Origin → 403; `DELETE` audited. |
| VC-M2-03 | 55 | unit | `renderMarkdown` over the XSS corpus → output has no `<script`, no `on*=` attributes, no `href`/`src` with `javascript:`, `vbscript:`, `data:`; `![x](https://evil.example/p.png)` → no `<img>` to an external host; every `<a>` has `rel="noopener noreferrer"`. |
| VC-M2-04 | 19 | e2e | Product named `</script><script>alert(1)</script>` with description containing the XSS corpus: PDP renders text literally; JSON-LD script parses as JSON; no dialog fires; console shows no CSP violation from our own scripts. |
| VC-M2-05 | 58 | int | Draft/archived product: PDP 404, absent from `/products`, sitemap, JSON-LD; admin preview works for staff only. |
| VC-M2-06 | 20 | unit | Merge patch `{"__proto__":{"x":1}}` and `{"constructor":{"prototype":{"x":1}}}` → rejected or ignored; `({}).x` stays undefined. |
| VC-M2-07 | 43, 49 | int | Generated authz matrix extended to catalog/media/inventory routes; every mutation audited; inventory adjustment without reason → 422. |

## M3 — Search and discovery
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M3-01 | 61 | int | `q` empty → 422; 101 chars → 422; `q=%` or `q=_` returns only items literally containing them (wildcards escaped); `q=a` uses no trigram path (assert via spy/explain); `sort=password_hash` → 422; `attr.unknown=1` → ignored or 422 as specified; `limit=1000` → 422; draft items never returned. |
| VC-M3-02 | 19, 61 | e2e | Search for each XSS corpus string → rendered as text in the results header, input and "no results" message; no dialog. |
| VC-M3-03 | 62, 94 | int | Zero-result query `ali@example.com 0501234567 4111111111111111` stored as text with placeholders replacing the email, phone and digit run; stored row has no session/customer/IP columns. `buildSearchDocument` fixture with customer/order data in context → output contains only catalog fields. |
| VC-M3-04 | 54 | int | 61 searches/min from one IP → 429. |

## M4 — Gift boxes
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M4-01 | 63 | int, int-pg | `POST /box-builder/validate` and add-to-cart of a custom box: child not `box_eligible` → item error; unpublished child → error; children over capacity → error; child quantity 0/−1/101 → 422; body with `price`, `unitPriceMinor`, `total` → 422; gift message of 201 code points → 422 (and the DB CHECK rejects 201 directly), 200 → ok, U+202E stripped; total equals packaging + Σ children from DB regardless of input. |

## M5 — Cart, delivery, checkout (verifier: security-engineer + QA)
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M5-01 | 63 | int | `POST /cart/lines` with `{variantId, quantity, unitPriceMinor: 1}` → 422; `POST /checkout/orders` with `totalMinor`, `discountMinor`, `deliveryMinor`, `currency: "USD"`, `status: "confirmed"`, `isTest: false` (each separately) → 422. Change the variant price in DB between cart view and checkout with the old expected total → 409 `cart-changed` with updated cart; order total always equals DB-computed values (DB totals CHECK holds). |
| VC-M5-02 | 63 | int | Quantity 21 with `max_per_line=20` → 422; 51st line → 422; quantity `"2"`, `2.5`, `-2`, `9007199254740993` → 422. |
| VC-M5-03 | 64 | int | Place order with no `Idempotency-Key` → 400/422; same key + same body twice → identical response, one order; same key + different body → 422 `idempotency-key-reused`; customer B reusing A's key → independent result (no replay of A's response). |
| VC-M5-04 | 64 | int-pg | 50 concurrent orders for the last unit → exactly 1 succeeds, others `out-of-stock`; `reserved ≤ on_hand` holds. |
| VC-M5-05 | 46, 67 | int | Customer A: `PATCH/DELETE /cart/lines/{B's lineId}` → 404 (same as random id); guest cart cookie of another guest's cart value guessed/modified → new empty cart, never B's. GET `/cart` without a cart cookie creates no DB row. Login merges guest cart and invalidates the guest token (old cookie → empty cart). |
| VC-M5-06 | 65 | int | 4th open `pending_payment` order from the same cart/customer → rejected; 11th order/hour from one IP → 429; expiry job releases reservations after TTL (clock injected) and marks orders `expired`. |
| VC-M5-07 | 77 | int | After placement the response sets `__Host-mg_oa` (HttpOnly, Secure, Lax) and no token appears in the JSON body or any URL; `GET /orders/{number}/status` without session/cookie → 404; with A's order cookie on G's number → 404; DB stores only the token hash. |
| VC-M5-08 | 09 | int | Every M5 mutation route passes the VC-M0-07 CSRF cases (generated). |
| VC-M5-09 | 16, 54 | int | Delivery quote with a city outside configured zones → no methods; address fields over limits → 422; phone `+99450123` (invalid AZ) → 422. |

## M6 — Payments (verifier: security-engineer + QA)
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M6-01 | 70 | int | Webhook with no signature → 401; signature over a different body (one byte changed) → 401; signature with the wrong secret → 401; valid signature with timestamp 6 min old (if scheme has one) → 401; unknown `{provider}` path → 404; in all cases no `payment_events` row and a security log event. Comparison uses `timingSafeEqual` (code review + unit test with different-length signatures → 401, no exception leak). |
| VC-M6-02 | 71 | int | Valid `paid` event → order `confirmed`, stock converted, redemption final, one `payment_events` row with outcome `applied`. Same event again → 200, no second transition, outcome unchanged. Event for an unknown `providerRef` → stored with outcome `unknown_payment`, alert, no state change. `failed` after `paid` → ignored (outcome `stale`/`duplicate_state`), payment stays `paid`. Processing error injected in Tx B → 2xx already returned after Tx A, event unprocessed, reconcile job retries, alert after 5 attempts. |
| VC-M6-03 | 71 | int | `paid` event with amount 1 qəpik less, or currency `USD` → payment `failed_verification`, order not confirmed, alert log; direct SQL attempt to set `paid` without `verified_amount_minor = amount_minor` → CHECK violation. |
| VC-M6-04 | 72 | int | Order expired by job, then a valid `paid` event arrives → payment `paid`, order flagged for review, alert, stock not re-reserved, event outcome not `error` (requires AR-2/G-7; FAIL until implemented). |
| VC-M6-05 | 73 | int, e2e | Provider return via cross-site `POST` to the return route without cookies → 303 to the result page, no state change; the result page shows pending until the webhook; visiting the "success" return URL for an unpaid order never changes status. |
| VC-M6-06 | 68 | e2e, cfg | No `<input>` with `autocomplete` `cc-*`, or names like `card`, `pan`, `cvv`, `cvc` on checkout, payment and sandbox pages; checkout/payment pages load scripts only from self (CSP + network log); payment redirect is a top-level navigation to the adapter's allowlisted origin. |
| VC-M6-07 | 69, 21 | int | Adapter returning `redirectUrl` on a non-allowlisted origin → payment initiation fails safely (5xx problem `payment-provider-unavailable`), nothing returned to the client. Outbound call to a host outside the adapter config is impossible (unit test of the HTTP client wrapper). |
| VC-M6-08 | 05, 76 | int, ci | `APP_ENV=production` + `PAYMENT_PROVIDER=sandbox` → startup fails (no override variable exists; `PAYMENTS_ALLOW_SANDBOX` is absent from `config.ts` and `.env.example`); `APP_ENV=staging` + sandbox → starts. Production compose sets `APP_ENV: production` literally; the deploy smoke step requests the sandbox page and sandbox webhook on the production host and fails/rolls back on anything but 404. With a real provider configured: `/odenis/sandbox/{id}` → 404 and `POST /payments/webhooks/sandbox` with a valid sandbox signature → 404. Sandbox payment → `is_test=true`, admin test badge, excluded from analytics. Admin settings API has no key that changes provider/mode (attempt → 422 unknown field). |
| VC-M6-09 | 75, 42 | int, int-pg | Refund without `payments.refund` → 403; without fresh TOTP → 401 `two-factor-required`; amount > captured − refunded → 422; two concurrent refunds that together exceed capacity → one succeeds; same `Idempotency-Key` replay → one refund; audit row with reason. |
| VC-M6-10 | 74 | int | Reconcile job with `fetchStatus` returning `paid` with a wrong amount → `failed_verification`, never `paid`. |
| VC-M6-11 | 46, 77 | int | `POST /orders/{B's number}/payments` as A → 404; a second open payment attempt while one is `initiated` → conflict (one-open-per-order). |

## M7 — Accounts and order operations
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M7-01 | 46, 78 | int | Generated customer matrix: A on B's `/account/orders/{n}`, `/account/addresses/{id}` (GET/PATCH/DELETE) → 404, indistinguishable from a random id; A's order detail contains no internal notes, staff names, provider payloads. |
| VC-M7-02 | 28 | int | Password change with wrong current password → 422, no change; success → other sessions 401, current session rotated, notification queued. |
| VC-M7-03 | 27 | int | Email change without current password → rejected; before verifying the new address the old email still logs in; verification link of purpose `email_change` used as reset → rejected; old address notified. Guest orders with email X are not visible in an account registered as X until X is verified; after verification they appear. |
| VC-M7-04 | 31 | int | Account deletion without password → rejected; with password → PII anonymised (`customers`, addresses, order contact/address snapshots), sessions revoked, order totals intact, audit row. |
| VC-M7-05 | 36 | e2e | Customer sees active sessions and "sign out other devices" revokes them. |
| VC-M7-06 | 77, 54 | int | Guest lookup with the right number + wrong email, wrong number + right email, unknown number → identical response; correct pair → cookie token (TTL 1 h), result has city + masked name and no address line, phone or email; 11th lookup/hour per IP and 6th per order number → 429. |
| VC-M7-07 | 79 | int | Customer export without `customers.export` → 403; without fresh TOTP → 401; a customer named `=HYPERLINK("https://evil.example","x")`, `+1+1`, `-1`, `@SUM(1)`, `\tcmd` → exported cells start with `'`; `Content-Disposition: attachment; filename="customers-<date>.csv"`; audit row with row count. |
| VC-M7-08 | 56 | unit | Tracking link `javascript:alert(1)`, `//evil.example`, `http://plain` → 422; `https://courier.example/t/1` → ok. |
| VC-M7-09 | 80, 52 | int | Email jobs log template id, message id, recipient pseudonym only; SMTP transport config has `requireTLS: true` and `tls.rejectUnauthorized` not disabled. |
| VC-M7-10 | 83 | int | Retention jobs (clock injected) delete expired sessions, used/expired auth tokens after 7 d, guest carts after 30 d, idempotency records after 24 h, rate-limit buckets hourly. |
| VC-M7-11 | 43, 49 | int | Admin order/customer/delivery routes in the authz matrix; cancel without `orders.cancel` → 403; forbidden transition → 409; all audited; internal notes never in customer responses. |

## M8 — Promotions
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M8-01 | 66 | int-pg | Single-use coupon, 10 concurrent placements → exactly 1 order holds it; per-customer limit 1 with 5 concurrent orders by A → 1; cancel/expiry releases the hold (`used_count` decremented exactly once even if the release job runs twice). |
| VC-M8-02 | 66, 54 | int | Coupon `SAVE10` / `save10` / ` save10 ` → same coupon; 21 applies/hour on one cart → 429; 31 applies/hour from one IP across new carts → 429. Bulk-generated codes are ≥ 10 chars from the documented alphabet. |
| VC-M8-03 | 66 | unit (property) | fast-check: for random carts and promotions, total ≥ 0, discount ≤ eligible subtotal, Σ line discounts = order discount. |
| VC-M8-04 | 63 | int | Client-sent `discountMinor` or `promotionId` on cart/checkout → 422; expired or not-yet-started promotion (Asia/Baku boundaries, clock injected) not applied. |

## M9 — Content and SEO
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M9-01 | 55 | unit, e2e | Pages and rich-text blocks with the XSS corpus render inert (VC-M2-03 rules); no dialog in a browser. |
| VC-M9-02 | 56 | int | Navigation/homepage/banner URLs `javascript:alert(1)`, `//evil.example`, `/\evil.example`, `data:text/html,…`, 2049 chars → 422; DB CHECK rejects `//evil.example` (G-13 fixed). |
| VC-M9-03 | 57 | int | Preview route: without staff session → 401/redirect; with `content.write` → 200 with `frame-ancestors 'self'`; every other admin route still has `frame-ancestors 'none'`. |
| VC-M9-04 | 19 | int | Organization/Breadcrumb JSON-LD built from admin-entered store name `</script><script>alert(1)</script>` contains no `</script`. |

## M10 — Analytics
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M10-01 | 81 | int | `from`/`to` 400 days apart → 422; `granularity=hour; DROP` → 422; responses contain no customer names/emails; `is_test` and demo orders excluded by default. |
| VC-M10-02 | 79, 42 | int | Analytics export without `analytics.export` → 403, without fresh TOTP → 401; CSV formula neutralisation as VC-M7-07 (product names starting with `=`). |

## M11 — Production readiness (verifier: security-engineer + QA + code-reviewer)
| ID | SEC | Method | Check → expected |
|---|---|---|---|
| VC-M11-01 | all | ci | All automated VC checks above pass on `main` on PostgreSQL 18; no open SEC exceptions past expiry. |
| VC-M11-02 | 06 | manual | On the host: `testssl.sh`/`sslyze` (owner-run) → only TLS 1.2/1.3, valid public certificate; HSTS on every response including errors and `/media`. |
| VC-M11-03 | 88 | ci | OWASP ZAP baseline against the compose stack: no unreviewed High/Medium alerts; every remaining alert triaged in the task log. |
| VC-M11-04 | 86 | ci | Dependency and image scans: zero high/critical with fix available; SBOM attached to the release image. |
| VC-M11-05 | 89, 91 | manual | Host checklist: `sshd -T` shows `passwordauthentication no`, `permitrootlogin no`; firewall rules 22/80/443 only; unattended upgrades enabled; `.env` mode 600 owner deploy user; `docker inspect app` shows non-root, read-only rootfs, `CapDrop: [ALL]`; `ss -ltn` shows no 5432 on public interfaces. |
| VC-M11-06 | 90 | manual | Production roles: app connects as `mg_app`; `mg_owner` not used by the running app; `mg_app` cannot `CREATE` in `public`; audit grants as VC-M1-23. |
| VC-M11-07 | 92 | manual | Restore drill: off-host copy decrypts only with the offline age key (host has no private key: `grep -r AGE-SECRET-KEY` on the host finds nothing); off-host credential cannot delete objects (attempt fails); drill uses no seeded staff passwords (G-16); measured RPO/RTO recorded. |
| VC-M11-08 | 53 | manual | Trigger each alert once (bad webhook signatures, staff lockout, backup failure) → owner receives the alert. |
| VC-M11-09 | 02 | doc, manual | Rotation runbook exercised once for `CURSOR_SECRET` and `TOTP_ENC_KEY` (key id rollover) on staging; no secret appears in git history (gitleaks full-history scan). |
| VC-M11-10 | 80 | manual | SPF, DKIM, DMARC (`p=quarantine` or stricter) published for the sender domain; test message passes all three. |
| VC-M11-11 | 93, 05 | manual | Staging requires basic auth/IP allowlist and sends `X-Robots-Tag: noindex`; production has `PAYMENT_PROVIDER` ≠ sandbox, `MAIL_TRANSPORT=smtp`, no demo data (`is_demo` count 0). |
| VC-M11-12 | all | manual | Threat model re-read against the as-built system; new routes/integrations since M1 added; residual risks listed in §5 accepted in writing by the owner via the Team Lead (customer single-factor auth, no separate log system, single host). |
