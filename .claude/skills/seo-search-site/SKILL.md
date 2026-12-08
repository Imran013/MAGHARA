---
name: seo-search-site
description: SEO rules specific to a search-centric website with AI-generated answers - indexation policy for internal search result pages and facets, crawl-budget control, curated landing pages, rendering requirements, canonicalization of query parameters, AI-generated content risk, multilingual hreflang, and AI crawler policy. Complements the general `seo` skill. Use when defining URL structure, indexation, or rendering for search, result, filter, or answer pages.
---

# SEO for a Search-Centric Site

Use the general `seo` skill for on-page fundamentals (titles, meta, headings, structured data, sitemaps) and `core-web-vitals` for performance. This skill covers what is specific to a site whose core feature is search and AI answers.

## 1. Internal search result pages

- Query-driven result pages (`/search?q=...`) are infinite URL spaces. Default policy: do not let them be crawled or indexed.
  - To save crawl budget: `Disallow` the search path in `robots.txt`.
  - If such URLs are already indexed and must drop out: serve `<meta name="robots" content="noindex">` (or `X-Robots-Tag`) and keep them crawlable until they drop, then disallow. A `robots.txt` disallow hides the `noindex` from crawlers — do not apply both at once during removal.
- Never link to arbitrary query URLs from crawlable navigation, sitemaps, or "popular searches" lists unless those are curated landing pages (below).
- AI answer pages generated per query follow the same policy. Mass-publishing AI-generated answer pages for indexing risks Google's scaled-content-abuse spam policy.

## 2. Curated landing pages (the indexable search surface)

- For valuable, recurring intents (identified from search analytics), create stable, human-reviewed landing pages with clean URLs (`/topics/<slug>`), unique title/description/H1, introductory content, curated results, and internal links.
- Each landing page has a self-referencing canonical, appears in the XML sitemap with accurate `lastmod`, and is reachable through normal links.
- A landing page that would be thin or near-duplicate is not created.

## 3. Facets and parameters

- Decide per facet whether it creates a distinct, valuable page. Default: facet/filter/sort URLs are not indexed.
- Options per Google's faceted navigation guidance: disallow facet parameters in `robots.txt`, or keep filter state in the URL fragment (`#`) which crawlers generally ignore. `rel="canonical"` and `nofollow` are hints and do not stop crawling.
- If some facet combinations are indexable: fixed parameter order, standard `&` separators, lowercase values, no empty-result pages (return 404 or noindex for zero results), and canonical to the normalized URL.
- Tracking parameters (`utm_*` etc.) never create indexable variants; canonical strips them.

## 4. Rendering

- Indexable content (landing pages, documents/items, category pages) must be present in the server-rendered HTML response: title, meta, canonical, H1, main text, links, structured data. Do not rely on client-side rendering for these.
- Interactive search UI and streamed AI answers may be client-rendered; they are not the indexable surface.
- Links are real `<a href>` elements with crawlable URLs; no navigation through click handlers only.
- Soft 404s: unknown item/landing URLs return HTTP 404/410, not 200 with an empty page.

## 5. Item/document pages

- If the site exposes individual documents or entities that search returns, each gets a stable canonical URL and appropriate structured data type (e.g. `Article`, `Product`, `Organization` — whatever matches the content; validate with Rich Results Test).
- Do not add `WebSite` + `SearchAction` markup expecting a sitelinks search box: Google retired that feature in November 2024 (the markup is harmless but has no effect there).
- Breadcrumbs (`BreadcrumbList`) mirror the real site hierarchy.

## 6. Multilingual

- If the site serves multiple languages (e.g. `az`, `en`, `ru`): one URL per language version (subdirectory or subdomain per ADR), reciprocal `hreflang` annotations including `x-default`, `<html lang>` set correctly, no automatic redirect based on IP; language switcher uses links.
- Slugs: decide in an ADR whether Azerbaijani letters (ə, ğ, ı, ö, ü, ş, ç) appear in URLs or are transliterated; apply consistently and redirect alternatives with 301.

## 7. Crawler and AI-bot policy

- `robots.txt` rules for AI crawlers are a product/legal decision recorded in an ADR (which user agents may crawl, for search vs. training). Implement exactly the decided policy; verify against each vendor's documented user-agent tokens.
- `llms.txt` is optional and not a ranking signal; add only if the ADR requests it.

## 8. Monitoring

- Search Console (and other engines' tools): coverage/indexing reports, crawl stats (watch for crawl spikes on parameter URLs), Core Web Vitals, structured data errors.
- Alert on sudden growth of indexed URL count (parameter leak) or drop (accidental `noindex`/disallow).
- Pre-release check for templates: robots meta, canonical, hreflang, status codes, and that staging environments are blocked from indexing (authentication preferred over `robots.txt` alone).

## 9. Review checklist

- [ ] Search/answer/facet URLs not indexable; method matches the current state (noindex vs. disallow).
- [ ] Indexable pages are server-rendered with canonical, unique metadata, and crawlable links.
- [ ] Unknown URLs return real 404; zero-result facet pages not indexable.
- [ ] Sitemap contains only canonical, indexable, 200-status URLs.
- [ ] hreflang reciprocal and complete (if multilingual).
- [ ] AI crawler rules match the recorded ADR.
