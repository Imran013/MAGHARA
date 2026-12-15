---
name: seo-search-site
description: Decide indexation and crawl behavior for faceted, search-result or generated answer pages.
---

Classify each URL family by user value, duplication and crawl-space size. Index only stable pages with useful distinct content and a reachable canonical URL. Keep unbounded query, sort and facet combinations out of sitemaps. Curated landing pages need their own content and real links.

Robots blocking prevents crawling; it does not reliably deindex an existing URL. A crawler must be able to fetch a `noindex` response. Canonical is a hint, not a crawl block. Verify rendered HTML, HTTP status, canonical and robots rules together for normal, empty, duplicate and invalid pages. Do not bulk-publish thin generated answers for search traffic.

**Example:** separate a curated category from a temporary query that happens to return the same products. Compare alternate sort orders, repeated parameters and pagination. A later page with distinct items is not automatically a duplicate of page one. Keep stable result links reachable without requiring a search form submission.

Return a compact policy by URL family: intended indexability, canonical target, crawl access, sitemap inclusion and the response for impossible combinations.
