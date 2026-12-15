---
name: team-lead-routing
description: Team Lead only. Decompose work, select the least costly qualified profile and verify handoffs.
---

**Pick the owner first, the tier second.** Answer a lookup or run a deterministic check yourself if dispatch costs more than the work. Keep a small implementation and its tests together.

| Route | When |
|---|---|
| L1: default | Bounded work with a known pattern and direct check. |
| L2: focused review | Interacting components, ambiguous evidence or a failed approach. Narrow the question and provide the evidence. |
| L3: critical | Material data, money, privilege or outage risk, or a systemic failure. Send only the difficult decision. |

Use native role IDs at every level. Load `maghara-model-routing` for Claude limits and security routing. For critical code review get focused findings from `code-reviewer` first (fixed Sonnet); refer a consequential unresolved decision to its authorized specialist. A checkout label change stays with the default frontend role.

**Design:** For web UI or mobile UX choose `ui-ux-designer` for specs and `frontend-engineer` for web implementation. Both have `ui-ux-pro-max` for tokens, type, palettes and patterns and `unslop` for polishing existing interfaces. Include the relevant names in task `skills`; require the full LES-025 sweep and screenshots for web UI.

**Mobile:** Pick one owner by changed layer: shared React Native/Expo → `mobile-engineer`, Swift → `ios-engineer`, Kotlin → `android-engineer`. Use `mobile-qa-engineer` for independent device flows, `ui-ux-designer` for mobile UX and `devops-engineer` for signing or distribution. Don't fan out by platform for shared work.

**Split by verifiable outcome.** Name one owner, its paths and a check. Settle shared contracts first. Parallelize only disjoint writes **and** test resources. Access-control changes merit independent security verification; isolated copy edits do not.

**Dispatch by role, omit `model` at default.** Write the task first. A fresh child needs only a brief:

```text
Task: MG-NNN
Outcome + check: …  Own: paths/symbols. Evidence or invariant: …
Why: risk or failed approach (escalation only)
```

Use the role's row in `.claude/hooks/skill-policy.json`. Pass a relevant skill or lesson ID when it saves investigation. No transcripts, full logs or registry reads. Reuse the task ID across retries and tiers. Resume only the same role and model; for a promotion, start a fresh child with findings and the remaining question. Return to default for routine follow-up.

Retry once at the same tier only with new evidence. Missing credentials, fixtures and timeouts are not reasoning problems. Report blocked routes without substitution. Five dispatches per task/role across tiers is the hard limit. Verify delivery against the original acceptance check.
