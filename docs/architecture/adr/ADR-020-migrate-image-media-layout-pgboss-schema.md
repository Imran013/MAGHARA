# ADR-020 — Migrate/ops image target, media key → path layout, pg-boss schema ownership

- Status: Proposed · Date: 2026-12-08 · Task: MG-025 · Deciders: software-architect (Team Lead to accept). Resolves MG-021 (devops) follow-ups and threat-model G-10. Amends ADR-012 (image, migrations), ADR-009 (keys), ADR-008 (pg-boss schema). **Security-relevant (DB privileges, served files): security-engineer verification.**

## Context
1. ADR-012 says "one image for all environments" and runs migrations with `docker compose run --rm app npm run db:migrate`. The runtime image is Next.js standalone output: no `npm` scripts, no `drizzle-kit`/`tsx`, no sources. That command cannot work. MG-021 added a second Dockerfile target, `migrate`.
2. `deployment-strategy.md` §4 still names the roles `maghara_migrator`/`maghara_app`. ADR-015 fixed them as `mg_owner`/`mg_app`/`mg_readonly`.
3. Caddy serves `/media/*` from the media volume with `handle_path` (prefix stripped). ADR-009/overview give keys as `media/<sha-prefix>/<id>-<w>.<ext>`, and the DBA schema has an `-orig` key. SEC-59 forbids storing originals. The key → file → URL mapping must be one rule.
4. The DBA schema gives `mg_app` `CREATE` on schema `pgboss` (G-10). SEC-90 prefers no DDL for the runtime role.

## Options
- Migrations: **(a) a second image target `migrate` built from the same build stage of the same commit**, vs (b) bundling a compiled migrator and CLIs into the runtime image (extra bundling step, ops code inside the internet-facing image), vs (c) running migrations from CI over SSH with a checkout (host needs Node and sources).
- Media keys: **key relative to `MEDIA_ROOT`, URL = `/media/` + key**, vs keys that carry the `media/` prefix (prefix duplicated in path or URL mapping).
- pg-boss: **schema owned by `mg_owner` and migrated by `db:migrate`; the runtime does no DDL**, vs `mg_app` with `CREATE` on `pgboss`.

## Decision
- **Images (amends ADR-012).** One build per commit produces two images:
  - `runtime` (default target; standalone, minimal, serves traffic).
  - `migrate` (from the same `build` stage, so the same sources, lockfile and migrations; non-root UID 10001; read-only root FS; `/tmp` tmpfs; `CMD node --import tsx scripts/db/migrate.ts && node --import tsx scripts/db/grants.ts` (no npm in the image)).
  - Both are tagged with the commit SHA, pushed, scanned (Trivy, fail on high/critical with a fix), given an SBOM, and deployed **by digest**.
  - "One image for all environments" now means "one build per commit, promoted unchanged across environments".
  - The `migrate` image:
    - is never a long-running service, publishes no ports, and joins only the internal `back` network;
    - is the only container that receives `mg_owner` credentials;
    - is also the runner for ops CLIs: `staff:bootstrap`, `staff:recover` (with an `mg_app` URL, ADR-018), and later `search:reindex` and `media:verify`.
  - Deploy order: pull both digests → `docker compose run --rm migrate` → `docker compose up -d app` → smoke checks. On rollback, the previous app digest runs against the expanded schema (expand/contract, ADR-003).
- **DB role names (aligns ADR-012 to ADR-015):** `mg_owner` (DDL, migrate image and restore drill only), `mg_app` (runtime and CLIs), `mg_readonly` (backups, verification).
- **Media keys (amends ADR-009):**
  - Storage key = path **relative to `MEDIA_ROOT`**, format `<p>/<assetId>-<width>.<ext>`:
    - `<p>` = first 2 hex characters of the SHA-256 of the uploaded bytes (directory fan-out);
    - `<assetId>` = the UUIDv7 of `media_assets`;
    - `<width>` ∈ {320, 640, 960, 1440, 2048}, never larger than the source width (no upscaling);
    - `<ext>` ∈ {`avif`, `webp`, `jpg`}.
  - Regex: `^[0-9a-f]{2}/[0-9a-f-]{36}-(320|640|960|1440|2048)\.(avif|webp|jpg)$`.
  - File path = `MEDIA_ROOT/<key>`. Public URL = `/media/<key>`. `MediaStorage.publicUrl(key)` is the only place that builds it.
  - The JPEG fallback is one re-encoded variant at min(1440, source width). **The original upload is never stored.** `media_assets` has no file of its own (DBA: drop or repurpose the `-orig` key; `media_variants.format` CHECK becomes `avif|webp|jpeg`).
  - Caddy: `handle_path /media/*` with `root` = the media volume mount, which matches this mapping. It serves only `.avif/.webp/.jpg` (404 otherwise) with the SEC-60 headers.
  - The dev-only route handler serves the same paths and rejects keys that fail the regex.
  - Writes go to a temporary name in the same directory and are renamed afterwards (atomic). Files are mode 0644.
- **pg-boss schema (G-10, accepts the SEC-90 preferred variant):**
  - Schema `pgboss` is owned by `mg_owner` and created and migrated by `db:migrate`, using the pg-boss version pinned in the same lockfile. Every queue the code defines is created there too if queue creation needs DDL.
  - The app starts pg-boss with schema migration disabled and does not create queues at runtime.
  - `mg_app` gets `USAGE` on `pgboss` and DML on its tables and sequences (default privileges), and no `CREATE`.
  - **M0 spike gate:** verify pg-boss 12.41.0 starts and processes jobs under these grants. If it cannot (for example, it needs DDL at runtime), fall back to the DBA's original design (`mg_app` with `CREATE` only on `pgboss`) under the SEC-90 conditions: `pgboss` in no role's `search_path`, no `SECURITY DEFINER` function in it. Record the result in the spike report.

### Clarification 2026-12-09 (MG-042): variant widths are a closed set; the JPEG fallback snaps to it
"JPEG fallback at min(1440, source width)" conflicted with the closed width set in the key regex (a 1200 px source would need key width 1200). Rule:
- **Every variant width (AVIF, WebP and JPEG) is a member of {320, 640, 960, 1440, 2048} and ≤ the source width.** The regex and the Caddy/dev-handler key checks stay unchanged.
- **JPEG fallback width = the largest allowed width ≤ min(1440, source width)** (snap down, never upscale). Example: 1200 px source → AVIF/WebP 320/640/960, JPEG 960. Exactly one JPEG per asset.
- **Uploads narrower than 320 px are rejected** (422 `validation`, field `file`), so every asset has at least one variant of each format.
- Rejected alternative: an open width in the key (`-[0-9]{2,4}`): it gains up to one extra resolution step for odd-sized sources, but makes keys non-deterministic across sources and weakens the closed allowlist. Staff guidance: upload images ≥ 2048 px wide.
- Follow-ups:
  - DBA (`schema.md` `media_variants`/`media_assets`, M-media migration): `CHECK (width IN (320,640,960,1440,2048))`; `CHECK (storage_key LIKE '%-' || width::text || '.%')` (key width = column width); `CHECK (format <> 'jpeg' OR width <= 1440)`; `CREATE UNIQUE INDEX … ON media_variants (asset_id) WHERE format = 'jpeg'`; `media_assets.width CHECK (width BETWEEN 320 AND 20000)`. "Width ≤ source width" is cross-table and stays app-enforced (single writer, unit-tested).
  - Backend: the variant planner computes widths from the set and snaps the JPEG width as above; upload validation rejects width < 320 before encoding; unit tests for sources 319, 320, 1200, 1440, 1600 and 3000 px.

## Consequences
- + Migrations and ops CLIs have a reproducible, scanned image tied to the exact app commit. The runtime image stays minimal.
- + One unambiguous media mapping for app, Caddy, backups and a future S3 adapter (keys unchanged).
- + The runtime DB role has no DDL anywhere (if the spike passes).
- − Two images to push and scan per commit (CI time only).
- − pg-boss upgrades now go through `db:migrate`, which is the right place for schema changes anyway.
- Follow-ups: devops (deploy script pulls/pins both digests; restore drill uses the migrate image; Caddy extension allowlist); DBA (role/grant changes for `pgboss`, media key CHECKs); backend (`MediaStorage` key builder, pg-boss start options).

## Revisit when
A separate worker container is introduced (ADR-008), media moves to object storage, or the migrate image's dev-dependency CVE noise becomes a burden (then prune it to production deps + migrator).
