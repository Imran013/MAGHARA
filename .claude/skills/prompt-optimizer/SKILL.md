---
name: prompt-optimizer
description: Improve a model prompt against specific failure cases, quality and token cost.
---

Define input, observable output and a few representative failures. Keep stable policy in the prompt, task-local facts in the request. Remove a redundant instruction only if the same cases still pass. Compare with the same model and inputs, including one held-out case; report quality and input size separately. For cross-family ports use `references/model-family-notes.md`; for repeated failures use `references/meta-optimization-loop.md`.

**Example:** a classifier invents a category when evidence is missing. Add an explicit unknown outcome and one borderline example. Compare valid, ambiguous and unsupported inputs; check that the fix does not make everything unknown. Prefer a deterministic schema check for allowed labels and independent review for meaning.

Change one variable per experiment. Preserve the original prompt, model settings and scoring rules. Repeat noisy cases, count regressions and compare cost per acceptable result. A shorter prompt with more retries may cost more overall.

Read `GUIDE.md` (section Failure Modes) only when a model prompt fails on specific cases and needs a targeted fix; otherwise do not open it.
