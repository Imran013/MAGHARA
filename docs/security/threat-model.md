# MAĞARA — Threat Model

- Status: Proposed (MG-016, 2026-12-08). Author: security-engineer. Covers the accepted architecture (ADR-001…ADR-014), `api-contracts.md`, `domain-model.md`, `deployment-strategy.md`, the DBA physical design `docs/architecture/database/schema.md` (MG-015), and the design page specs (MG-013).
- Method: STRIDE per trust boundary plus e-commerce abuse cases. Each threat points to the testable requirement(s) in [security-requirements.md](security-requirements.md); verification steps are in [verification-checklist.md](verification-checklist.md).
- Review triggers: payment provider chosen (Q-03), admin host decision (SEC-48), hosting chosen (Q-16), any new external integration, owner authorisation of the AI phase (SEC-94), or any change to `src/server/identity|payments|http/**`.

## 1. Scope and assumptions
In scope: the single Next.js app (storefront SSR, `/admin`, `/api/v1`), pg-boss jobs in the same process, PostgreSQL 18, the media volume served by Caddy, SMTP egress, the payment provider (sandbox now, real adapter later), CI/CD (GitHub Actions, GHCR), the VPS host, and backups.

Out of scope: the provider's own hosted payment page and PCI controls; the owner's mailbox and DNS provider; the agent team's own tooling (covered by `.claude/hooks` and LES-001…LES-006); AI search/RAG (deferred, §9).

Assumptions (re-check when they change):
1. One production host, one app instance, launch load ≤ 20 req/s (ADR-001).
2. Staff are few (≤ 15), known to the owner, and use personal devices and browsers that may also browse the storefront.
3. No third-party JavaScript is loaded anywhere (Q-17 default: no analytics or tracking scripts).
4. The provider uses a full-page redirect and signs its server-to-server notifications (to be confirmed at Q-03).
5. Agents never get production credentials; deploys need the owner's approval (ADR-012).

## 2. System summary and data flows
```
Browser (guest/customer) ──HTTPS──► Caddy ──► app: proxy.ts → RSC pages / /api/v1 handlers → src/server modules ─► PostgreSQL (data, sessions, audit, pgboss)
Browser (staff)          ──HTTPS──► Caddy ──► app: /admin pages / /api/v1/admin/* (staff realm)             ─► media volume ◄── Caddy /media/* (public, read-only)
Payment provider ──signed webhook──► Caddy ──► /api/v1/payments/webhooks/{provider}
app ──HTTPS──► provider API (create, status, refund)        app (jobs) ──SMTP/TLS──► mail relay ──► recipient inbox ──links──► app
GitHub Actions ──► GHCR image ──(owner-approved deploy, SSH)──► host; backup container ──age-encrypted──► off-host target
```

## 3. Actors and attacker capabilities
| ID | Actor | Capabilities | Main goals |
|---|---|---|---|
| AT-1 | Anonymous internet user / bot | Any HTTP request, unlimited IPs (proxies, residential botnets), automated tooling | Credential stuffing, account enumeration, scraping, coupon brute force, stock hoarding, DoS, XSS/injection probing |
| AT-2 | Malicious customer | Valid customer account and guest carts; controls own request bodies | Price/discount tampering, IDOR on others' orders/addresses, coupon limit races, free goods via payment flow abuse |
| AT-3 | Competitor | As AT-1/AT-2 | Sales volume (sequential order numbers), stock levels, price scraping |
| AT-4 | Low-privilege staff (Support, Catalog editor) or a compromised staff account | Valid staff session with limited permissions; can enter content shown to customers and staff | Privilege escalation, data export, stored XSS against higher-privileged staff, refund fraud |
| AT-5 | Phisher / session thief | Lures staff or customers to attacker pages; may steal one factor | Account takeover, CSRF, open-redirect abuse in phishing |
| AT-6 | Forged payment notifier | Can POST anything to the webhook URL; may replay captured provider events | Mark unpaid orders paid, replay or reorder events |
| AT-7 | Supply-chain attacker | Publishes a malicious npm version or compromises a GitHub Action | Code execution in CI or production, secret theft |
| AT-8 | Host-level attacker | Code execution in the app container (via an RCE CVE) or VPS access | Read secrets and DB, tamper with audit, encrypt/destroy data and backups |
| AT-9 | Network attacker | Passive/active on customer or staff networks | Session theft over plaintext, downgrade |

## 4. Assets and data classification
| Class | Assets | Where | Protection (SEC) |
|---|---|---|---|
| **Secret** | Password hashes, session/email/order-access tokens (hashed at rest), TOTP secrets (AES-GCM), recovery-code hashes, `CURSOR_SECRET`, `TOTP_ENC_KEY`, `SANDBOX_WEBHOOK_SECRET`, `LOG_HMAC_KEY`, `SESSION_SECRET` (purpose to be defined), DB role passwords, provider keys, SMTP credentials, age private key (offline), GHCR/deploy credentials | DB, host `.env` (600), GitHub environment secrets, owner's offline store | SEC-01…05, 24, 32, 39, 40, 52, 82, 87, 92 |
| **Confidential-PII** | Customer name, email, phone, addresses, recipient name/phone, gift/card messages, order contents linked to a person, `notes_customer`, IPs, staff names/emails | DB, backups, emails, logs (must not be), exports | SEC-17, 49, 52, 62, 77–79, 82–84, 92 |
| **Integrity-critical** | Prices, discounts, totals, stock counts, promotion counters, order/payment/delivery status, refunds, roles and permissions, audit log, published content | DB | SEC-43–46, 49–51, 63–76 |
| **Internal** | Analytics aggregates, internal order notes, settings, low-stock data | DB, admin UI | SEC-43, 78, 81 |
| **Public** | Published catalog, content, media | DB, media volume, caches | SEC-55–60 |
| **Availability** | Storefront, checkout, webhook endpoint, admin, jobs, backups | Host | SEC-11, 24, 54, 65, 89–93 |

## 5. Trust boundaries, threats and mitigations

Likelihood/impact: H/M/L. "Residual" is what remains after the listed requirements are met.

### TB-1 Internet ↔ Caddy edge
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T1.1 | I | Session cookies or tokens observed on plaintext HTTP or after TLS downgrade | L/H | SEC-06 (TLS 1.2+, HSTS), SEC-33 (`__Host-`, `Secure`) | First-visit HSTS gap until preload (owner decision) |
| T1.2 | S/E | Client-supplied `X-Forwarded-For` spoofs the IP to evade rate limits; `X-Forwarded-Host` poisons absolute URLs (password-reset link poisoning) | M/H | SEC-12 (trusted-proxy CIDRs, Caddy overwrites, `APP_ORIGIN` for every absolute URL) | none known |
| T1.3 | E | Internal Next.js headers (`x-middleware-subrequest`, class of CVE-2025-29927) used to skip `proxy.ts` | M/H if proxy were the auth layer | SEC-12 strips them; SEC-15/43/44 never rely on the proxy for authorization | none |
| T1.4 | D | Large bodies, slow requests, decompression or JSON nesting bombs | M/M | SEC-11 (64 KB/10 MB at Caddy and handler, depth 20, 15 s deadline) | Volumetric DDoS is out of reach without a CDN (owner, Q-16) |
| T1.5 | I | Version/stack disclosure via `Server`, `X-Powered-By`, errors, health bodies | M/L | SEC-08, 13, 14 | none |

### TB-2 Customer/guest browser ↔ storefront and `/api/v1` (public, cart, customer)
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T2.1 | S | Credential stuffing against customer login from many IPs | H/H | SEC-24 (hash concurrency cap), SEC-26 (per-IP + per-email limits, global failure alert), SEC-23 (breached list) | Distributed slow stuffing below per-email thresholds; no MFA for customers (owner decision; ASVS 6.3.3 "documented combination" — accepted risk to record) |
| T2.2 | I | Account enumeration via login/register/reset messages, lockout text, or timing | H/M | SEC-25 (identical responses, dummy hash, email-keyed lock, ≤ 50 ms median delta) | Registration of an existing email emails the real owner (by design) |
| T2.3 | D | Targeted lockout of a known customer (attacker fails 5 logins) | M/M | SEC-26: the lock never blocks password reset and a reset clears it | Short-term annoyance only |
| T2.4 | T/E | Price, discount, total, currency, stock or status fields injected into cart/checkout bodies | H/H | SEC-17, 63 (strict schemas reject; `pricing` is the only source), DB totals check (schema §12) | none |
| T2.5 | T | Quantity abuse: 0, negative, fractional, huge numbers, > 50 lines, oversized custom box | H/M | SEC-16, 63; DB `CHECK (quantity BETWEEN 1 AND 100)` | none |
| T2.6 | I/E | IDOR: read/modify another customer's orders, addresses, cart lines, payment retry, order status | H/H | SEC-46 (actor filter inside the SQL, identical 404), SEC-67, 77, 78 | none if the generated matrix stays complete |
| T2.7 | S | Session fixation or cross-realm cookie reuse | L/H | SEC-32, 33, 35, 47 | none |
| T2.8 | T | CSRF on cookie-authenticated JSON endpoints (including multipart and text/plain form tricks) | M/H | SEC-09 (Origin required and equal, `Sec-Fetch-Site`, JSON content type), SEC-33 SameSite | Same-site subdomains (e.g. a future blog) would be same-site: keep `__Host-` cookies and exact Origin match |
| T2.9 | T/I | Reflected/stored XSS through search terms, product names in JSON-LD (`</script>` breakout), markdown, admin-entered URLs (`javascript:`, `//evil`) | M/H | SEC-07 (nonce CSP, `strict-dynamic`), SEC-19 (`jsonLdScript` escaping), SEC-55/56, schema nav URL check (needs fix, §8 G-13) | CSP style exceptions (`style-src-attr`) allow CSS injection only, not script |
| T2.10 | S | Open redirect via `returnTo` after login used in phishing | M/M | SEC-21 | none |
| T2.11 | D | Stock hoarding: unpaid orders reserve the last units; also COD abuse if enabled | M/M | SEC-54, 65 (limits, max open orders, alert), short reservation TTL | A determined botnet can still hold stock for up to the TTL |
| T2.12 | T | Coupon brute force (new cart per attempt) and concurrent redemption beyond limits | M/M | SEC-54 (per cart + per IP), SEC-66 (≥ 50-bit codes, limits held at placement under row lock) | Guest per-customer limits are best effort (new emails) |
| T2.13 | I | Guest order lookup brute force (sequential order numbers + guessed email/phone) exposing PII | M/M | SEC-54 (per IP + per order number), SEC-77 (minimal masked result, 1 h token) | Sequential numbers leak sales volume to AT-3 (Info; owner can choose a random suffix, Q-28) |
| T2.14 | S | Account squatting: attacker registers or uses post-checkout "Hesab yarat" with a victim's email to see the victim's guest orders | M/M | SEC-27 (link guest orders only after email verification) | none |
| T2.15 | I | Email-link tokens leak through query strings (Caddy logs, Referer) or are consumed by mail link scanners | M/M | SEC-30 (fragment + POST, `no-referrer`), SEC-52 (no query strings in logs) | none |
| T2.16 | D | CPU exhaustion through argon2 hashing, trigram search on 1–2 letter queries, expensive facet combinations | M/M | SEC-24, 54, 61, 11 | none at launch scale |
| T2.17 | I | PII typed into the search box stored in zero-result analytics | M/L | SEC-62 | Some free text remains; 90-day retention |

### TB-3 Staff browser ↔ admin realm
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T3.1 | S | Phished staff password | M/H | Mandatory TOTP (SEC-38, 39), recovery codes (SEC-40), no remember-me | TOTP is phishable in real time; WebAuthn later (ADR-005 revisit) |
| T3.2 | S | TOTP brute force or replay of an observed code | L/H | SEC-39 (last-step replay guard, 5-attempt kill of partial session), SEC-38 lock | none |
| T3.3 | E | Partial session (password only) used on admin endpoints | M/H | SEC-34 (5-min partial session accepted only by 2FA endpoints), schema: no admin access without `two_factor_verified_at` | none |
| T3.4 | E | Missing permission check on a route or Server Component page | M/H | SEC-43 (declared permission, generated tests for routes and pages), SEC-44 (module checks) | New routes outside `defineRoute` — lint/test must enumerate the file tree |
| T3.5 | E | Role escalation: a `staff.manage` holder grants themself or a friend permissions they lack, edits the Owner role, or removes the last Owner | M/H | SEC-45 (subset rule, no self-change, Owner immutable, last-Owner trigger), SEC-42 step-up | none |
| T3.6 | E/I | **Storefront XSS → admin takeover**: if admin and storefront shared one origin, any script running on a storefront page in a staff browser could call `/api/v1/admin/*` with the staff cookie | L/H | SEC-07 (strict CSP); **SEC-48 separate admin origin (accepted, ADR-016)**: host-only staff cookie, exact `ADMIN_ORIGIN` check, `same-site` rejected | XSS on the admin host itself (SEC-07, 19, 55) |
| T3.7 | T/E | Stored XSS from a low-privilege editor (product names, markdown, homepage payloads, gift messages, customer names shown in admin) against an Owner | M/H | SEC-19 (React escaping only), SEC-55, 56, 16 (control/bidi stripping), SEC-07 | none |
| T3.8 | I | Bulk PII exfiltration via exports or audit viewer; CSV formula injection that executes on the staff PC | M/H | SEC-79 (permission, step-up, formula neutralisation, audit with row count), SEC-49 (no secrets in audit) | A legitimate exporter can still leak data (insider; audit is the detective control) |
| T3.9 | T | Insider refund fraud or silent stock adjustments | M/M | SEC-75 (permission, step-up, idempotency, capacity under lock, audit), schema append-only ledger | Collusion of two Owners (2-person rule is ASVS L3 2.3.5, not adopted) |
| T3.10 | R | Staff deny an action; audit rows edited or deleted | M/M | SEC-49–51 (same-transaction audit, triggers, grants), off-host backups (SEC-92) | An attacker with `mg_owner` can disable triggers (DBA §3); off-host copy is the final control |
| T3.11 | E | Admin switches production to the sandbox provider and "pays" orders with the Approve button | M/H if built as a setting | SEC-05, 76 (env-only mode, refused in production, no admin switch) | none |
| T3.12 | S | Default or seeded staff credentials on internet-facing staging, restore-drill environments or production | M/H | SEC-41 (bootstrap CLI, no seeded staff passwords), SEC-93 (staging behind auth) | none |
| T3.13 | T | Clickjacking of admin actions | L/M | SEC-07/08 `frame-ancestors 'none'`; preview route `'self'` only (SEC-57) | none |

### TB-4 Payment provider ↔ app
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T4.1 | S/T | Forged webhook marks an order paid | H/H | SEC-70 (raw-body signature, constant-time compare, provider allowlist), schema `CHECK` paid ⇒ verified amount | Depends on provider signature quality (review at Q-03) |
| T4.2 | T/R | Replay or duplicate events; reordering (`failed` after `paid`) | H/M | SEC-71 (unique `(provider, provider_event_id)`, state machine, stale guard), timestamp window | none |
| T4.3 | T | Amount/currency mismatch (paid 1 ₼ for a 100 ₼ order, e.g. by altering the redirect request) | M/H | SEC-69 (amount from the order), SEC-71 (`failed_verification`, never `paid`) | none |
| T4.4 | S | Browser return URL treated as proof of payment | M/H | SEC-73 (return route changes nothing), ADR-006 | none |
| T4.5 | T | Late `paid` after the order expired: money captured, stock released, transition rejected → event loops in `error` | M/H | **SEC-72 (needs schema/state-machine change, §8 G-7)** | Until fixed, captured money is invisible to staff |
| T4.6 | I | Card data enters our scope (embedded fields, fake card inputs on the sandbox page) | L/H | SEC-68 (redirect only, SAQ A, no third-party scripts) | Acquirer confirmation pending (Q-03) |
| T4.7 | E | Sandbox adapter or its webhook reachable in production | L/H | SEC-05, 76 | none |
| T4.8 | T | Provider `redirectUrl` or outbound calls redirected to attacker hosts (adapter bug, DNS) | L/M | SEC-69 (origin allowlist, TLS verification, no redirect following) | none |
| T4.9 | D | Provider outage blocks checkout | M/M | Timeouts (10 s), orders stay `pending_payment`, reconciliation job (SEC-74), NFR-06 messaging | Business impact only |
| T4.10 | T | Provider returns by cross-site POST; Lax cookies absent; CSRF guard rejects; customers see errors and pay twice | M/M | SEC-73 (page route, 303 to GET result page), `payments_one_open_per_order_uq` | none |

### TB-5 App ↔ PostgreSQL (and jobs)
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T5.1 | T/I | SQL injection via sort/filter/search params or raw fragments | L/H | SEC-18 (builder/tagged template, `sql.raw` banned, LIKE escaping, allowlists) | none |
| T5.2 | E | App compromise gains DDL or can rewrite audit history | M/H | SEC-90 (`mg_app` without DDL), SEC-51 (append-only grants + triggers) | pg-boss `CREATE` on schema `pgboss` (§8 G-10) |
| T5.3 | T | Oversell and double redemption under concurrency | H/M | Conditional `UPDATE` reservations, promotion holds (SEC-64, 66), DB checks; CI concurrency suite on real PostgreSQL | none |
| T5.4 | I | DB leak exposes usable credentials | L/H | Only hashes of tokens/passwords; TOTP secrets encrypted with a key outside the DB (SEC-24, 32, 39) | Customer PII in clear (DB at rest); full-disk encryption depends on the host provider |
| T5.5 | D | Long queries or lock waits exhaust the pool | M/M | Role-level `statement_timeout`, `lock_timeout`, `idle_in_transaction_session_timeout` (schema §15), SEC-11, 81 | none |
| T5.6 | T | Job handlers act without an actor and bypass authorization | L/M | SEC-44 (system actor in `Ctx`, explicit), jobs triggered only by committed business data | none |

### TB-6 Admin upload ↔ media pipeline ↔ public `/media`
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T6.1 | E | Polyglot file (JPEG + HTML/JS) or SVG served from our origin → XSS | M/H | SEC-59 (magic bytes, no SVG, always re-encode), SEC-60 (fixed Content-Type, `nosniff`, `CSP: sandbox` on `/media`) | none |
| T6.2 | D | Pixel flood / decompression bomb / animated frames exhaust CPU and memory | M/M | SEC-59 (40 MP cap, first page only, concurrency 2, 20 s timeout), SEC-11 | none |
| T6.3 | T | Path traversal through filenames or the dev media handler | L/H | SEC-60 (server-generated keys, path containment check) | none |
| T6.4 | I | EXIF GPS/device data published | M/L | SEC-59 (metadata stripped) | none |
| T6.5 | E | libvips/sharp RCE via crafted image | L/H | SEC-86 (patch SLA), SEC-89 (non-root, read-only rootfs, `noexec` volume) | Zero-days |
| T6.6 | I | Draft product images reachable before publication | M/L | Unguessable content-addressed keys (SEC-58 accepted) | Accepted |

### TB-7 App ↔ SMTP ↔ inbox ↔ links back
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T7.1 | S | Phishers spoof the store's sender domain | M/M | SEC-80 (SPF, DKIM, DMARC before go-live) | Depends on owner DNS (Q-19) |
| T7.2 | T | Header/template injection through names, gift messages | L/M | SEC-22 | none |
| T7.3 | D | Email bombing a victim via register/reset/resend | M/L | SEC-54 (per IP + per email + 1/min resend) | none |
| T7.4 | I | Reset link points to an attacker host (Host-header poisoning) | M/H | SEC-12, 22 (`APP_ORIGIN` only) | none |
| T7.5 | I | Tokens and PII in SMTP/job logs | M/M | SEC-52, 80 | none |

### TB-8 Server ↔ client rendering (RSC payloads, bundles, caches)
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T8.1 | I | Whole DB rows (hashes, internal fields) serialized into RSC payloads passed to Client Components | M/H | SEC-17 (explicit DTOs; HTML/RSC grep test) | none |
| T8.2 | I | Secrets compiled into client bundles (`NEXT_PUBLIC_*`, server module imported by a client file) | M/H | SEC-03 (`server-only`, canary scan) | none |
| T8.3 | I | Personalised responses cached and served to another user (`'use cache'` misuse, `s-maxage` on a session response) | M/H | SEC-37 (`private, no-store`, no personal data in cache scopes) | none |
| T8.4 | T/E | Deserialization RCE in the RSC protocol (class of CVE-2025-55182) | L/H | SEC-86 (48 h critical SLA), SEC-89 container hardening | Zero-days |

### TB-9 Supply chain and CI/CD
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T9.1 | T/E | Malicious npm version (install script or runtime payload) | M/H | SEC-85 (exact pins, lockfile integrity, `ignore-scripts`, provenance check, 7-day cooldown, review of new deps) | Compromise of an already-trusted pinned version's next patch, mitigated by cooldown |
| T9.2 | T/E | Compromised or retagged GitHub Action steals secrets | M/H | SEC-87 (SHA pins, least `permissions`, no secrets in PR workflows) | none |
| T9.3 | E | PR from a fork exfiltrates deploy secrets | L/H | SEC-87 (no `pull_request_target` with PR checkout; deploy only from `main` with owner approval) | none |
| T9.4 | I | Secret committed to git | M/H | SEC-04 (gitleaks), SEC-02 | History rewrite needs the owner (force-push rule) |
| T9.5 | T | Unreviewed changes to security-critical paths | M/H | SEC-87 (security verification for listed paths), CLAUDE.md verifier rule | none |

### TB-10 Host, secrets, backups, staging
| ID | STRIDE | Threat / abuse path | L/I | Mitigation | Residual |
|---|---|---|---|---|---|
| T10.1 | E | Container escape or lateral movement after app RCE | L/H | SEC-89 (non-root, read-only, `cap_drop ALL`, `no-new-privileges`, no Docker socket, internal DB network) | Kernel zero-days |
| T10.2 | I | `.env` read by other host users or included in images | L/H | SEC-02, 04, 89, 91 | Host root compromise exposes everything on the host |
| T10.3 | D/T | Ransomware or an attacker deletes local and off-host backups | L/H | SEC-92 (age encryption with an offline private key, append-only off-host credentials, retention at the target) | Target must support append-only (owner choice, Q-16) |
| T10.4 | I | Backups leak PII | L/H | SEC-92 (encrypted before leaving the host), backup-recovery doc §7 | none |
| T10.5 | R | No separate log system; logs lost or altered after host compromise | M/M | SEC-53 (alerts), audit rows in off-host backups | ASVS 16.4.3 gap, owner-accepted |
| T10.6 | E | Staging open to the internet with sandbox payments and demo data | M/M | SEC-93 (basic auth/IP allowlist, noindex), SEC-41 (no seeded staff) | none |

## 6. Top risks (ranked)
| Rank | Risk | Threats | Why it ranks here | Key controls |
|---|---|---|---|---|
| 1 | Custom authentication flaws (enumeration, lockout, fixation, TOTP replay, partial sessions) | T2.1–T2.3, T2.7, T3.1–T3.3 | Own code (ADR-005), internet-facing, high impact | SEC-23…42, M1 verification by security-engineer |
| 2 | Payment integrity (forged/replayed/late webhooks, amount mismatch, sandbox in prod) | T4.1–T4.7, T3.11 | Direct money loss; one design gap open (late success) | SEC-68…76 |
| 3 | Broken access control (admin route without permission, IDOR, role escalation) | T2.6, T3.4, T3.5 | Many routes; generated tests are the only scalable check | SEC-43…47, 46 matrix |
| 4 | Storefront XSS escalating to admin on a shared origin | T2.9, T3.6, T3.7 | Single origin + staff browsing the shop | SEC-07, 19, 48, 55, 56 |
| 5 | Server-side price/stock/coupon authority bypass and races | T2.4, T2.5, T2.12, T5.3 | Classic e-commerce abuse, automatable | SEC-63…67, concurrency suite |
| 6 | Supply chain (Next/React RSC CVEs, npm, Actions) | T8.4, T9.1–T9.3 | Recent critical CVEs in the exact stack | SEC-85…88 |
| 7 | PII leakage (logs, exports, RSC payloads, lookup, search logs) | T2.13, T2.17, T3.8, T7.5, T8.1 | Many small paths; legal exposure (Q-14) | SEC-17, 52, 62, 77, 79, 82 |
| 8 | Upload pipeline abuse | T6.1–T6.5 | Admin-only, but image parsers are a common RCE/DoS vector | SEC-59, 60 |
| 9 | Host compromise and backup destruction | T10.1–T10.4 | Single host, no separate log system | SEC-89…93 |
| 10 | Availability abuse (stock hoarding, hashing, search) | T1.4, T2.11, T2.16 | No CDN/WAF in budget | SEC-11, 24, 54, 65 |

## 7. Recommended architecture changes (for software-architect via Team Lead)
| ID | Change | Severity of the gap it closes | Affects | Decide by |
|---|---|---|---|---|
| AR-1 | Serve admin on a separate origin (`ADMIN_ORIGIN`, e.g. `admin.<domain>`), routed by Caddy to the same app; storefront host 404s admin paths (SEC-48, ASVS 3.5.4 L2) | Medium (defence in depth vs. T3.6) | ADR-005 amendment, `proxy.ts`, Caddyfile, `config.ts`, CSRF guard | Before M1 implementation |
| AR-2 | Late `paid` after `expired`/`cancelled`: allow payment `expired→paid` and `cancelled→paid` (verified event only) and add an order review flag (`review_required_at`, `review_reason`) without auto-confirming (SEC-72) | High (captured money invisible, events loop as `error`) | domain-model §4, `status_transitions`, state machine | Before M6 |
| AR-3 | Order access by DB-stored random token in an HttpOnly cookie instead of a "signed order-access token" (SEC-77); add table `order_access_tokens` | Medium (revocation, no token in URLs) | `api-contracts.md` §5.1, schema | Before M5 |
| AR-4 | Customer sessions get an absolute lifetime of 90 days (SEC-34) | Low (ASVS 7.3.2) | ADR-005, `customer_sessions.absolute_expires_at` | Before M1 |
| AR-5 | In `APP_ENV=production` the sandbox provider is refused even with `PAYMENTS_ALLOW_SANDBOX=true` (flag honoured only in staging) (SEC-05) | Medium (T3.11/T4.7 misconfiguration) | ADR-006, `config.ts` | Before M6 |
| AR-6 | Staff password reset path (email token + TOTP) and first-Owner bootstrap CLI; no seeded staff credentials anywhere, including restore drills (SEC-41) | High (otherwise teams add default admins) | ADR-005, `api-contracts.md` §5.3, `auth_tokens` purpose check, backup-recovery §5 step 6 | Before M1 |
| AR-7 | Step-up TOTP (≤ 10 min) for sensitive staff actions (SEC-42) | Medium | ADR-005, `defineRoute` option | Before M1 |
| AR-8 | Email-link tokens in the URL fragment, consumed by POST only (SEC-30) | Medium | Frontend routes for verify/reset/invite | Before M1 |
| AR-9 | New secret `LOG_HMAC_KEY`; define or remove `SESSION_SECRET` (SEC-02, 52) | Low | `deployment-strategy.md` §4, ADR-014 "recipient hash" | M0 |
| AR-10 | Nonce CSP forces dynamic rendering of every HTML route; confirm in the M0 spike that this is compatible with Cache Components data caching and NFR-04, rather than relaxing CSP later (SEC-07) | Low (risk of a later `'unsafe-inline'` regression) | ADR-010/overview §11 | M0 |
| AR-11 | Rate limiter: keep DB-backed counters for security-sensitive routes; consider an in-process limiter for the general 300/min public GET bucket to avoid a DB write per page view | Low (availability) | ADR-005 / overview §7 | M3 |
| AR-12 | Password minimum 12 for staff (SEC-23) | Low | ADR-005 | M1 |

## 8. Cross-check of the DBA physical design (`docs/architecture/database/schema.md`, MG-015)
Confirmed as meeting the requirements: separate `customer_sessions`/`staff_sessions` with 32-byte `token_hash` only (SEC-32); `staff_sessions.absolute_expires_at` and `two_factor_verified_at` (SEC-34, 42); `totp_last_used_step` replay guard (SEC-39); atomic single-use `auth_tokens` consumption (SEC-29, 30); last-Owner deferred trigger (SEC-45, partly); three-layer append-only enforcement for `audit_log` with a CI grants test (SEC-51); `payment_events` `UNIQUE (provider, provider_event_id)` with a two-transaction inbox and a `paid ⇒ verified_amount = amount` CHECK (SEC-70, 71); refund capacity reserved atomically (SEC-75); promotion limits held at placement (SEC-66); `store_settings` never holds secrets (SEC-02, 76); `mg_readonly` for dumps and age key offline (SEC-90, 92).

Gaps (owner of the fix in brackets):
| ID | Gap | Severity | Requirement | Fix |
|---|---|---|---|---|
| G-1 | `customer_sessions` has no absolute expiry column | Low | SEC-34 | Add `absolute_expires_at timestamptz NOT NULL` + `CHECK (expires_at <= absolute_expires_at)` [DBA] |
| G-2 | Lockout state lives on account rows (`failed_login_count`, `locked_until`), so unknown emails cannot be locked identically and existing accounts incur an extra write (enumeration by message and timing) | Medium | SEC-25, 26 | Key login failure counting and lock state by normalised email in `rate_limits` (or a `login_throttle` table) for all emails; keep the account columns only for staff unlock/audit, or drop them [DBA + backend] |
| G-3 | `auth_tokens` CHECK `(purpose='staff_invite') = (staff_user_id IS NOT NULL)` makes staff password reset impossible; no purpose for customer email change and no column for the pending new email | Medium | SEC-27, 41 | Purposes `email_verify`, `password_reset`, `staff_invite`, `email_change`; allow `staff_user_id` for `password_reset`; add `target_email citext NULL` (required for `email_change`) [DBA] |
| G-4 | No storage for order-access tokens | Medium | SEC-77 | Table `order_access_tokens(id, order_id → orders RESTRICT, token_hash bytea(32) UNIQUE, origin CHECK IN ('checkout','lookup'), expires_at, revoked_at, created_at)` + cleanup [DBA, after AR-3] |
| G-5 | `staff_users.totp_secret_enc` has no key identifier; rotating `TOTP_ENC_KEY` would need a flag day; AAD binding not stated | Low | SEC-39 | Add `totp_key_id smallint NOT NULL` (or a version byte in the blob) and document AAD = `staffUserId‖keyId` [DBA + backend] |
| G-6 | Recovery codes stored as SHA-256 (32 bytes) | Medium if codes < 112 bits | SEC-40 | Keep SHA-256 only with ≥ 112-bit codes (24 base32 chars); otherwise argon2id PHC text [backend decides code length, DBA column type] |
| G-7 | Payment transitions lack `expired→paid` / `cancelled→paid`, and orders have no review flag: a late verified `paid` violates the status trigger and loops as outcome `error` | High | SEC-72 | AR-2: add transitions for verified events only, `orders.review_required_at`/`review_reason`, outcome `late_success` [architect → DBA] |
| G-8 | `failed_verification → paid|failed` manual resolution is allowed by the DB without any recorded justification | Medium | SEC-42, 49 | **Decided (ADR-017, accept-modified):** `POST /admin/payments/{id}/resolve` `{ to, reason }` with `payments.refund` + step-up; reason (1–300) stored in the append-only audit row in the same transaction; no extra column; `to:'paid'` still needs `verified_amount_minor = amount_minor` (DB CHECK). Verified adequate [backend] |
| G-9 | Last-Owner trigger checks only `status='active'`; an Owner without enrolled 2FA satisfies it; the Owner role's `staff_role_permissions` rows can be edited (only `DELETE` of system roles is guarded) | Medium | SEC-45 | **Decided (ADR-018, accept-modified):** Owner permissions resolved in code from the catalog, no permission rows, triggers block edits of Owner permission rows and the Owner role row; DB keeps "≥ 1 active Owner"; the 2FA condition is an app rule in the `staff` module (bootstrap/CLI recovery legitimately leave the only Owner without TOTP). Verified adequate: an Owner without TOTP still has no admin access; residual EX-03 [DBA triggers + backend rule] |
| G-10 | `mg_app` has `CREATE` on schema `pgboss` | Low | SEC-90 | Prefer pg-boss migration in `db:migrate` with app-side schema migration disabled; if kept, ensure `pgboss` is in no `search_path` and no `SECURITY DEFINER` function exists there [DBA + backend] |
| G-11 | Stale-event guard `occurred_at <= last_event_at` ignores events with equal timestamps and is undefined when the provider omits `occurred_at` | Low | SEC-71 | Compare only when both are non-null and strictly less; equal timestamps fall through to transition validity [backend] |
| G-12 | `audit_log` has no user-agent field; staff `ip` stored full (accepted); retention deletion path not defined (triggers block even `mg_owner`) | Low | SEC-49, 51, 83 | **Decided (ADR-019, accept-modified):** `metadata.uaHash`; retention = one reviewed migration run by `mg_owner` that disables the append-only trigger, deletes `WHERE at < cutoff` and re-enables it in one transaction. Verified adequate; residual EX-04 (the owner role can do this by design) [DBA documents] |
| G-13 | `navigation_items.url CHECK (url ~ '^(/\|https://)')` accepts protocol-relative `//evil.example` (open redirect / external link spoofing) | Medium | SEC-56 | `CHECK ((url ~ '^/' AND url !~ '^/[/\\]') OR url ~ '^https://')` plus the app-level validator (SEC-56) [DBA] |
| G-14 | Data classification §16 omits `cart_lines.gift_message`, `order_lines.gift_message` (free personal text) and `staff_sessions.ip_prefix` | Low | SEC-82 | Add them to the personal-data list [DBA] |
| G-15 | Gift message limit 300 in DB vs 200 in `checkout.md` | Low | SEC-63 | Team Lead fixes one value; contract and DB match [Team Lead → designer/DBA] |
| G-16 | Backup restore drill smoke step uses "staff login with a seeded `[DEMO]` account" | Medium | SEC-41 | **Decided (ADR-018, accept-modified):** no staff login in drills; the smoke step compares `staff_users` counts with the dump and expects the generic 401 from a wrong-password admin login; no invite is issued on restored data; demo seed creates staff only as `invited` with `password_hash = NULL` and no token. Verified adequate [DBA backup doc + devops drill script] |
| G-17 | `rate_limits` is UNLOGGED: a crash clears counters and current lockouts | Info | SEC-26 | Accept (documented); lockouts are short |

### 8.1 Decision status (MG-025, verified by security-engineer)
AR-1 → ADR-016; AR-2, G-7, G-8 → ADR-017; AR-6, AR-7, AR-12, G-3 (staff), G-6, G-9, G-16 → ADR-018; AR-3, AR-4, AR-5, AR-8, AR-9, AR-10, AR-11, G-1, G-2, G-3 (customer), G-4, G-5, G-11, G-12, G-13, G-15, G-17 → ADR-019; G-10 and media layout → ADR-020. G-14 (personal-data list) appears in no ADR and must be part of the DBA change task. Residual risks from simplified decisions: [exceptions.md](exceptions.md) EX-01…EX-09.

## 9. Deferred: AI search / RAG phase
Not built now (owner gate). When authorised, extend this model (SEC-94) for: indirect prompt injection through catalog and admin-authored text (LLM01 Prompt Injection), leakage of customer/order data into prompts or indexes (LLM02 Sensitive Information Disclosure), cost and latency abuse of model calls through the public search endpoint (LLM06 Unbounded Consumption), system prompt exposure (LLM08 Hidden Context Exposure), and model output rendered as HTML or used in queries (LLM10 Improper Output Handling). The existing seam is safe as long as `buildSearchDocument` and `catalog.item.changed` carry only published catalog data (SEC-62).

## 10. Open questions affecting this model
- Q-03 provider: signature scheme, timestamp in notifications, return method (GET/POST), refund API, SAQ A confirmation.
- Q-14/Q-15: PII retention and legal basis; audit retention period.
- Q-16: off-host backup target supports append-only credentials; whether a CDN/WAF is in budget.
- Q-19: domain for HSTS preload and the admin subdomain (AR-1).
- Owner decision to record: customers use single-factor passwords (no MFA) — accepted risk under ASVS 6.3.3.
