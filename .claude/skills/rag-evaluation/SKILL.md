---
name: rag-evaluation
description: Compare retrieval, answer quality, latency and cost on a fixed evaluation set.
---

Keep a held-out, versioned set of representative queries with relevance judgments. Include exact matches, paraphrases, rare intents, no-answer cases, access restrictions and the languages users actually use. Redact private data.

On the same index snapshot and query set, measure candidate recall@k separately from ranking (MRR/nDCG), then answer support, citation accuracy and correct abstention. Report per-slice regressions, not just the average. Inspect paired failures; with small samples, show uncertainty. If using an LLM judge, calibrate on human labels and swap pair ordering to check bias.

Compare latency, tokens and cost per acceptable answer. Commit to a release threshold before tuning, using the project's observed baseline. Do not claim an improvement from one cherry-picked answer.

**Example:** if a reranker improves average ranking but loses exact product identifiers, show the number of changed wins and losses on that slice. Inspect a paired miss before changing chunking. Track unsupported answers even when their cited document is relevant. For an inaccessible document, check both candidate exposure and final text; a correct refusal cannot undo a retrieval leak.

Return dataset and index versions, denominator, metric definition, deltas and any failed release criterion.
