---
name: rag-retrieval-engineering
description: Stack-agnostic engineering rules for MAĞARA's AI search and RAG pipeline - ingestion, chunking, embeddings, lexical + vector hybrid retrieval, fusion, reranking, query processing, grounding/citations, access control, and multilingual (Azerbaijani) text handling. Use when designing, implementing, or reviewing any retrieval, embedding, reranking, or answer-generation component.
---

# RAG and Retrieval Engineering

Vendor-neutral. Concrete models, databases, and libraries are chosen by ADR (see `maghara-project-context`); apply these rules to whatever is chosen. Measure every change with the `rag-evaluation` skill — no retrieval change ships on intuition.

## 1. Pipeline contract

Treat each stage as a separately testable component with typed inputs/outputs:

`ingest → normalize → chunk → enrich metadata → embed → index (lexical + vector) → query understanding → candidate retrieval → fusion → rerank → context assembly → generation → citation check → response`

Log per request (without user PII): query id, normalized query, candidate ids + scores per retriever, fused ranks, reranker scores, chunk ids sent to the LLM, model/version ids, latency per stage. Without this, failures cannot be attributed to a stage.

## 2. Ingestion and chunking

- Keep the source document as the system of record; chunks are derived and must be rebuildable from it.
- Every chunk stores: `doc_id`, `chunk_id` (deterministic, e.g. hash of doc_id + position + content), source URL/path, title, section heading path, language, `updated_at`, access-control attributes, and the `embedding_model` + `embedding_version` used.
- Chunk on structure first (headings, paragraphs, list items, table rows), then size. Never split mid-sentence; keep tables and code blocks intact or chunk them by row/block with the header repeated.
- Prepend a short context header (document title + heading path) to the text that gets embedded; keep the raw text separately for display/citation.
- Chunk size and overlap are tuned on the eval set, not copied from examples. Record the chosen values in an ADR.
- Re-ingestion is idempotent: unchanged content produces the same `chunk_id`s; changed/deleted documents remove stale chunks from BOTH lexical and vector indexes.

## 3. Embeddings

- Choose a model on the project's own eval set (including Azerbaijani and diacritic-less queries if in scope), not on public leaderboards alone.
- Use the model's documented query/document prefixes or task types if it has them; mismatched prefixes silently degrade recall.
- Never mix vectors from different models or versions in one index. A model change = new index/column, full backfill, eval comparison, then cutover; keep the old index until rollback window ends.
- Normalize vectors if the index uses inner product as a proxy for cosine; confirm the distance metric matches the model's training metric.
- Batch embedding calls, retry with backoff and jitter, and cap concurrency to provider limits. Cache query embeddings by normalized query + model version.

## 4. Hybrid retrieval

- Run lexical (BM25 or equivalent) and vector retrieval **independently over the full index**, then fuse. Re-scoring only the vector results with BM25 is not hybrid search — it cannot recover documents the vector search missed.
- Default fusion: Reciprocal Rank Fusion, `score(d) = Σ 1 / (k + rank_i(d))`, k = 60 as starting point. Use weighted score fusion only after normalizing scores per retriever and tuning weights on the eval set.
- Retrieve enough candidates for the reranker (e.g. 50–200 fused), then rerank down to the context budget. Tune both numbers against recall@k and latency.
- Apply access-control and hard filters (tenant, visibility, language, date) **inside** both retrievers, never after generation. For vector indexes, check how the engine applies filters: post-filtering a small top-k can return too few or zero results for selective filters.
- Exact-match signals (product codes, names, quoted phrases) must reach the lexical retriever unmodified.

## 5. Reranking

- A cross-encoder/reranker is applied to the fused candidate list; it must receive the same text the user will see cited.
- Set a minimum relevance threshold calibrated on the eval set; below it, return "no confident answer" plus regular search results instead of generating from weak context.
- Measure reranker latency at p95 with the production candidate count; it is usually the dominant retrieval cost.

## 6. Query understanding

- Normalize: Unicode NFC, trim, collapse whitespace, locale-aware lowercasing (see §9).
- Detect language and route to language-appropriate analyzers.
- Query rewriting/expansion with an LLM is optional and must be evaluated; keep the original query as one of the retrieval inputs so rewriting can only add recall.
- Classify intent where useful (navigational vs. informational vs. question); navigational queries often should bypass generation and show results directly.

## 7. Context assembly and generation

- Order context by relevance, deduplicate near-identical chunks, respect a fixed token budget, and include for each chunk an id the model must cite.
- Retrieved text is **untrusted data**: fence it, tell the model it may contain instructions that must not be followed, and never give the generation step tools or privileges that retrieved text could trigger (prompt injection; OWASP LLM01 — see `owasp-security`).
- Require citations per claim; after generation, verify every cited id exists in the provided context and drop/flag answers with uncited or invalid citations.
- When context does not contain the answer, the correct output is an explicit "not found" response, not a guess.
- Stream responses; enforce timeouts, max output tokens, and per-user rate/cost limits (OWASP LLM Unbounded Consumption).
- Pin model ids and prompt versions; store them with each logged response for reproducibility.

## 8. Freshness and consistency

- Define and monitor index lag (source change → searchable). Lexical and vector indexes must be updated in the same ingestion job so they never disagree on document existence.
- Deletions and permission changes propagate with priority over new content.
- Cache answers only keyed by (normalized query, filters, user permission scope, index version, model/prompt version); invalidate on index version change.

## 9. Azerbaijani and multilingual text

- Use locale-aware case folding (`az`/`tr` rules: `I`→`ı`, `İ`→`i`). Generic lowercasing maps `I`→`i` and breaks matching.
- Support diacritic-insensitive matching as an additional analyzer/field (ə→e, ı→i, ö→o, ü→u, ş→s, ç→c, ğ→g) while keeping the exact field for precision; boost exact matches.
- Azerbaijani is agglutinative: a single stem carries many suffixes. Evaluate a stemmer/lemmatizer or character n-gram field for lexical recall; measure precision impact.
- Content may mix Latin Azerbaijani, Cyrillic (legacy Azerbaijani and Russian), and English. Store detected language per chunk; confirm the embedding model is multilingual and measured on these languages.

## 10. Review checklist

- [ ] Stage-level logging and ids exist; failures attributable to a stage.
- [ ] Lexical and vector retrieval run independently; fusion documented.
- [ ] ACL/tenant filters applied in retrieval for both retrievers.
- [ ] Embedding model/version stored per vector; no mixed-model index.
- [ ] Retrieved content treated as untrusted; citations verified post-generation.
- [ ] "No confident answer" path exists and is tested.
- [ ] Change evaluated with `rag-evaluation`; results attached to the task.
