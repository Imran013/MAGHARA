---
name: seo
description: Check crawlability, metadata, canonicals, structured data and locale signals.
---

Inspect status, rendered HTML and robots/canonical signals for representative URLs. Check that links are crawlable, titles distinct and structured data reflects visible content. For localized pages verify reciprocal hreflang and canonical consistency. Validate representative markup using `references/STRUCTURED-DATA.md` when needed. Distinguish observed technical issues from speculative ranking changes.

Compare the initial HTTP response with the hydrated page. Follow redirects to the final URL and verify the sitemap, internal links and canonical point to a consistent indexable destination. Spot-check a normal page, an old URL, a missing item and one localized variant.

Example: a removed product returns a branded error screen with HTTP 200. Confirm the intended replacement or removal behavior before changing redirects. Report the observed URL class, conflicting signals, expected outcome and a repeatable check. A rendered title alone does not prove indexing.

Read `GUIDE.md` (section SEO audit checklist) only when auditing crawlability, indexation or metadata of a page; otherwise do not open it.
