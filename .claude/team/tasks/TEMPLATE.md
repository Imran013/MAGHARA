---
id: MG-NNN
title: <short imperative title>
type: feature | bugfix | research | review | chore
status: todo            # todo | in_progress | in_review | changes_requested | verified | done | blocked
owner: <agent-name>
verifier: <agent-name>  # must differ from owner for feature/bugfix
verified_by:            # set by Team Lead from the verifier's passing report
depends_on: []
owned_paths: []         # globs this task may modify
lesson: none            # bugfix: LES-NNN | queued | none
lesson_class:           # bugfix: none | covered | new | critical (maghara-lessons-protocol); none needs lesson_note
lesson_note:            # reason when lesson_class: none
complexity: medium      # low | medium | high | critical (maghara-model-routing)
security_risk: low      # low | standard | critical
skills: []              # inline list: skills the agent must load for this task
# Escalation (only to raise an agent above its default model; hook-checked):
# model_agent: <agent>, model_to: sonnet|opus, escalation_reason: <>= 15 chars>
# Opus also needs complexity: critical and opus_justification: <>= 15 chars>
created: YYYY-MM-DD
---

## Original request (owner, verbatim)
<Azerbaijani original, if this came from the project owner>

## Optimized prompt
<Prompt Engineer output>

## Read first
<Exact files, with line ranges or symbols for large ones. Read only these; for anything else, grep first and read only the matching part.>

## Acceptance criteria
- [ ] ...

## Log
<!-- Team Lead appends one line per handoff: date | from → to | status | note -->
