# ADR-007 — PostgreSQL full-text + trigram search behind `CatalogSearch`; documented RAG seam

- Status: Proposed · Amended by ADR-022 (MG-032, proposed: per-locale search documents) · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept). AI phase consultation: ai-engineer when the owner authorises RAG.

## Context
Traditional search is required now (Azerbaijani UI, users often type without ə/ş/ç/ğ/ı/ö/ü, small typos). AI search/RAG is explicitly deferred but must not require rework. Catalog size at launch is small (hundreds to low thousands of items).

## Options
1. **PostgreSQL FTS (`simple` config) + `pg_trgm` on application-normalised text**, behind an interface. No extra service; transactional consistency with catalog writes.
2. Meilisearch/Typesense. Excellent typo tolerance and facets; an extra stateful service, sync pipeline, and ops cost; overkill for the catalog size.
3. OpenSearch/Elasticsearch. Heavy for this scale.
4. PostgreSQL `turkish` snowball stemmer. Not Azerbaijani; mis-stems; rejected.

## Decision
- Interface `CatalogSearch` (`search`, `suggest`) in `src/server/search/`; storefront, discovery, and `/api/v1/search` depend only on it.
- Implementation `PostgresCatalogSearch`: `search_text` per sellable item, built only by `buildSearchDocument(item)` and normalised by `normalizeAz()` (Azerbaijani case mapping İ→i, I→ı before folding; fold ə→e, ş→s, ç→c, ğ→g, ı→i, ö→o, ü→u; collapse whitespace/punctuation). Stored `tsvector` (`simple`) with GIN; `pg_trgm` GIN on normalised name. Ranking: `ts_rank_cd` + trigram similarity + small boosts (in stock, featured); prefix match on the last token for suggestions; trigram fallback when FTS returns nothing.
- `search_text` updated in the same transaction as the item; `npm run search:reindex` rebuilds all.
- Facets computed in SQL over the filtered set (attribute value join), using the same filter engine as listings and discovery.
- **RAG seam** (no AI code now): structured typed attributes and locale-keyed text; `buildSearchDocument` as the single item-text source; `catalog.item.changed` jobs emitted on every catalog mutation; `SearchResponse.meta.engine` field (`"lexical"` now); a future `HybridCatalogSearch` implements the same interface selected by config with lexical fallback; `pgvector` can be added to the same PostgreSQL later.
- Verified on PGlite 0.6.2 (MG-012 probe): `unaccent` does not fold `ə`, `lower('İSMAYIL')` = `ismayil` (not Azerbaijani-correct) → normalisation must be in application code.

## Consequences
- + Zero extra infrastructure; consistent, testable in-process (PGlite) and in CI.
- + The AI phase adds an implementation and an indexer job consumer, not a rewrite.
- − Typo tolerance weaker than dedicated engines; acceptable at this catalog size; measured with a small golden query set (QA) before launch.
- Follow-up: `normalizeAz` property-based tests (S0.12); seo-engineer confirms `noindex` policy for search URLs.

## Revisit when
Catalog > 50k items, p95 search latency > 300 ms, measured zero-result rate stays high, or the owner authorises the AI phase.
