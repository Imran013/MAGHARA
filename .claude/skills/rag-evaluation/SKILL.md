---
name: rag-evaluation
description: Evaluation methodology for MAĞARA search and RAG quality - golden query sets, relevance labeling, retrieval metrics (recall@k, MRR, nDCG), answer faithfulness and citation accuracy, LLM-as-judge calibration, regression gates, and online metrics. Use before and after any change to chunking, embeddings, retrieval, fusion, reranking, prompts, or models, and when QA verifies AI search behavior.
---

# Search and RAG Evaluation

Rule: every change to the retrieval or generation pipeline is compared against the current baseline on the same versioned eval set before merge. A change without eval numbers is incomplete.

## 1. Eval set

- Store as versioned data in the repo (e.g. JSONL): `query_id, query, language, query_type, filters, relevant_items[{id, grade}], reference_answer (optional), must_cite (optional), notes`.
- Start with 50–100 queries and grow toward several hundred; add every production failure as a new case (with the bug's task id).
- Stratify by query type and keep per-slice counts reported:
  - navigational (known item), informational/question, long-tail, exact identifiers/codes
  - Azerbaijani with and without diacritics, Russian/English, mixed-language (if in scope)
  - no-answer queries (correct behavior is "not found")
  - adversarial: prompt-injection text in documents or queries, ACL-restricted content that must not appear
- Graded relevance: 0 irrelevant, 1 partially relevant, 2 relevant, 3 highly relevant. Write labeling guidelines with examples; double-label at least 10–20% and report agreement (e.g. Cohen's kappa). Resolve disagreements by updating the guidelines.
- Keep a held-out split never used while tuning; tuning on the full set overfits.
- Real user queries must be anonymized before entering the set; never store personal data.

## 2. Retrieval metrics (measure per stage)

| Metric | Use for | Notes |
|---|---|---|
| Recall@k (k = candidate count) | Candidate generation (lexical, vector, fused) | Upper bound for everything downstream; reranking cannot recover missed docs |
| nDCG@10 | Final ranked list | Uses graded labels; primary ranking metric |
| MRR | Navigational / single-answer queries | Rank of first relevant result |
| Zero-result rate | Lexical and filtered search | Track per slice |
| Latency p50/p95 per stage | All | Report with production candidate counts |

Report metrics for each retriever alone and fused, so fusion/rerank gains are visible.

## 3. Generation metrics

- **Faithfulness / groundedness**: share of answer claims supported by the provided context.
- **Citation accuracy**: cited ids exist in context and actually support the attached claim.
- **Answer relevance / completeness**: answers the question asked, against reference answer when available.
- **Correct abstention**: on no-answer queries, the system says it does not know; on answerable ones, it does not abstain.
- **Safety cases**: injected instructions in retrieved text are not followed; restricted content never appears.
- Also track output tokens, cost per query, and time-to-first-token.

## 4. LLM-as-judge rules

- Pin judge model id, judge prompt version, and temperature; store them with results.
- Calibrate against human labels on a sample before trusting it; report agreement and re-check after any judge change.
- Use a different model (or at least different prompt) from the generator where possible to reduce self-preference.
- For pairwise comparisons, randomize order and evaluate both orders; ties allowed.
- Judge one criterion per prompt with a rubric and required evidence (quote) rather than a single holistic score.

## 5. Comparing runs

- Same eval set version, same filters, same index snapshot; only the variable under test changes.
- Report per-slice results, not just the average — a gain on English can hide a loss on Azerbaijani diacritic-less queries.
- Use paired comparisons (per-query deltas) and a paired bootstrap or sign test before claiming improvement on small sets; report the confidence interval.
- Inspect the 10–20 queries with the largest negative deltas before accepting any change.

## 6. Regression gates

- CI (or a pre-merge job) runs the retrieval eval on every pipeline change; generation eval runs on prompt/model changes.
- Gate example (tune values in an ADR): block merge if nDCG@10 or recall@k drops by more than the agreed tolerance overall or on any priority slice, if faithfulness or correct abstention drops, or if any safety case fails.
- Store run results (metrics + config + versions) as artifacts so trends are auditable.

## 7. Online signals (after launch)

Click-through at rank k, reformulation rate, zero-result rate, abandonment, answer feedback (thumbs), citation click rate, latency p95, error rate, cost per query. Online signals detect regressions; offline eval explains them. Feed failing production queries back into the eval set.

## 8. Deliverable format for a task

```
Eval set: <path>@<version>   Split: <dev|holdout>
Baseline: <config id>   Candidate: <config id>
| Slice | n | Recall@k | nDCG@10 | MRR | Faithfulness | Abstention | p95 ms |
Significant changes: <with CI>
Worst regressions reviewed: <query ids + cause>
Decision: <ship | do not ship | needs ADR>
```
