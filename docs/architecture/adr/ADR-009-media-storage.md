# ADR-009 — Media on a local volume behind `MediaStorage`, sharp variants

- Status: Accepted (see DECISIONS.md) · Amended by ADR-020 (MG-025, proposed) · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept). **Security-relevant (file upload): security-engineer review.**

## Context
Admin uploads product, box, packaging, category, and content images. Storefront needs fast responsive images (LCP). No paid storage/CDN without approval; one host at launch.

## Options
1. **Local Docker volume + storage interface; variants pre-generated with sharp at upload; Caddy serves files with immutable caching.**
2. S3-compatible object storage (R2/S3/B2) + CDN. Best at scale; paid/external account needed now.
3. Store images in PostgreSQL (bytea). Bloats DB and backups; slow to serve.
4. `next/image` on-demand optimisation of originals. Runtime CPU per new size, cache on local disk anyway, harder to control output formats.

## Decision
- `MediaStorage` interface (`put`, `delete`, `publicUrl`) with adapter `local` (`MEDIA_ROOT`, Docker volume `media`).
- Upload pipeline (admin only, permission-gated): max 10 MB, allowlisted types by magic bytes (JPEG, PNG, WebP), sharp `limitInputPixels` 40 MP, auto-rotate then strip metadata, variants 320/640/960/1440/2048 px wide in AVIF and WebP, plus a JPEG fallback at 1440; *(JPEG fallback width amended by the ADR-020 clarification 2026-12-09: largest allowed width ≤ min(1440, source width).)* content-addressed immutable keys; DB `media_assets` row with dimensions, alt text (az), and variant list.
- Frontend renders `<picture>`/`srcset` from stored variants (or `next/image` with a custom loader returning variant URLs; `images.unoptimized` for these).
- Caddy serves `/media/*` read-only from the volume with `Cache-Control: public, max-age=31536000, immutable` and `X-Content-Type-Options: nosniff`; a dev-only route handler serves the same paths under `next dev`.
- Deletion: asset rows are soft-unlinked; orphan files removed by a weekly job after 30 days (backups keep history).
- Backups: daily archive of the media volume (ADR-012).

## Consequences
- + Zero external services; fast static serving; deterministic output sizes for performance budgets.
- − Single-host storage; moving to S3-compatible storage later = new adapter + one-off copy (keys unchanged).
- − Upload request latency includes encoding (~1–3 s per image), acceptable for admin.

## Revisit when
Multiple app hosts, a CDN is approved, or media volume > 50 GB.
