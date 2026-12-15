---
name: maghara-model-routing
description: Team Lead only. Apply MAĞARA Claude limits, risk classification and escalation rules.
user-invocable: false
---

Use `team-lead-routing` for ownership. Complexity (low, medium, high, critical) and security risk (low, standard, critical) are independent. Record both in the task. `.claude/hooks/model-policy.json` is authoritative.

- Default: omit `model`. Team Lead stays Sonnet/medium. Prompt, docs and skills stay Haiku. DBA, DevOps and code review stay Sonnet. SEO may rise from Haiku to Sonnet for difficult work. Other specialists, including all four mobile roles, start on Sonnet and may use Opus only for justified critical work.
- Importance: the lead decides without asking. For payments/orders, auth/crypto, inventory concurrency, core migrations, AI/RAG design, security-critical or cross-cutting architecture, send the difficult planning decision directly to an authorized Opus specialist. Return routine execution to default. A cosmetic edit in such a screen is not a critical decision.
- Escalate only for actual risk or a demonstrated reasoning blocker. Retry once with new evidence; never escalate missing access, fixtures or timeouts. Fixed roles report blockers. One escalation per role/task; five total dispatches per role/task maximum.
- Before raising, set `model_agent`, `model_to`, `escalation_reason` (at least 15 characters). Opus also requires `complexity: critical` and `opus_justification` (at least 15 characters). Pass the recorded Claude alias in `model`, with the same task ID and a short checkpoint. Mention the raise in the report.
- Security: low (copy, CSS, static UI, docs) needs no security dispatch. Standard (validation, dependency or configuration changes) gets focused Sonnet review. Critical (auth, secrets, payments, sensitive data, privileges, DB grants, hooks, permissions, LLM trust) requires Security; Opus only when justified. Run deterministic checks first. Re-verify MEDIUM+ findings; no repeat for exact LOW/INFO fixes.
- Never run same-role dispatches concurrently. No agent delegation chains. Keep QA independent and send results, not full logs.
