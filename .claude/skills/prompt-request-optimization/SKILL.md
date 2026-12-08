---
name: prompt-request-optimization
description: Converts the project owner's Azerbaijani (or mixed Azerbaijani/English/Russian) requests into precise English task prompts with scope, constraints, and testable acceptance criteria for MAĞARA task files. Use when writing the "Optimized prompt" section of a task file, when a request is ambiguous, or when turning an owner request into one or more MG tasks.
---

# Prompt Request Optimization (Azerbaijani → English)

The output is an English task prompt that a specialist agent can execute without seeing the original conversation. Meaning must be preserved exactly; nothing may be added that the owner did not ask for.

## Procedure

1. **Keep the original.** Copy the owner's request verbatim into the task file's "Original request" section. Never paraphrase it there.
2. **Translate for meaning, not words.** Produce a faithful English rendering first, then optimize. Resolve terms with the glossary below; when a term stays ambiguous, do not guess — list it under Open questions.
3. **Read project context.** Check `.claude/skills/maghara-project-context/DECISIONS.md` so the prompt uses decided technologies/terms and does not reopen settled decisions. If a request conflicts with a recorded decision, flag it; do not silently override.
4. **Split by owner and area.** One task per owning role and set of owned paths. Mark dependencies (`depends_on`) instead of bundling.
5. **Write the prompt** using the template below.
6. **Self-check** with the checklist before handing back to the Team Lead.

## Output template

```
Goal: <one sentence, outcome-focused>
Context: <only facts the agent needs: relevant decisions (by ID), files, prior tasks>
In scope: <bullets>
Out of scope: <bullets; state explicitly what NOT to touch>
Constraints: <decided stack, performance/security/a11y limits, owned_paths>
Acceptance criteria:
- [ ] <observable, verifiable condition; who/what verifies it>
Deliverables: <files, reports, test names>
Assumptions: <each marked ASSUMPTION; Team Lead confirms with owner if material>
Open questions: <blocking ambiguities, phrased so the owner can answer yes/no or pick an option>
```

## Acceptance criteria rules

- Each criterion is binary and checkable by a different agent (QA, reviewer) without asking the author.
- Prefer measurable thresholds over adjectives: "p95 search latency < X ms on dataset Y", not "fast"; "WCAG 2.2 AA on pages A, B", not "accessible"; "works at 320px, 768px, 1280px widths", not "responsive".
- If the owner gave no threshold, do not invent one silently: propose a value as an ASSUMPTION.
- Bug requests must include: observed behavior, expected behavior, reproduction steps (or "unknown — reproduce first"), and the regression-test requirement.

## Glossary: Azerbaijani terms that are often mistranslated

| Azerbaijani | Possible meanings | Resolve by |
|---|---|---|
| yükləmək / yükləmə | upload, download, install, load (page load) | Direction of data; if unclear ask |
| giriş | login, entry/home page, input, introduction | Screen or feature mentioned |
| çıxış | logout, exit, output | Same |
| baza | database, data set, knowledge base, base/foundation | "verilənlər bazası" = database; "bilik bazası" = knowledge base |
| axtarış | search (feature), search results, lookup | Which surface: search box, results page, API |
| sorğu | query (search/DB), request (HTTP), survey | Layer being discussed |
| səhifə | page (web page), pagination page | Context of lists |
| panel / admin panel | admin dashboard | Who uses it |
| dəyişmək | change, edit, replace, switch | Whether the old thing remains |
| silmək | delete (hard), remove from view, hide | Ask about recoverability |
| xəta / səhv | error, bug, mistake | Observed vs. reported |
| sürətli / tez | fast (latency), soon (deadline) | Time or performance |
| gözəl / müasir dizayn | visual quality request without spec | Convert to concrete criteria + ASSUMPTION |
| istifadəçi | end user, admin user, account | Role |
| hesab | account, calculation, bill | Context |
| bildiriş | notification (in-app, email, push) | Channel |

Mixed-language input is normal (Russian or English technical terms inside Azerbaijani sentences). Keep established English technical terms as-is; translate Russian terms to English.

## Azerbaijani-specific technical notes to carry into prompts

When a request touches search, text, or forms, add the relevant constraint explicitly:
- Alphabet includes ə, ğ, ı, İ, ö, ü, ş, ç. Case mapping is locale-sensitive: `I`→`ı` and `İ`→`i` under Azerbaijani/Turkish rules; default Unicode lowercasing produces wrong results.
- Users often type without diacritics (e.g. `e` for `ə`, `i` for `ı`, `s` for `ş`). Search features should state whether diacritic-insensitive matching is required.
- Content may also appear in Russian (Cyrillic) or English; state the languages in scope.

## Self-check (all must be true)

- [ ] Every requirement traces to the owner's words or is marked ASSUMPTION.
- [ ] No technology, library, or design choice introduced that is not in DECISIONS.md or requested.
- [ ] Out-of-scope list prevents the most likely scope creep.
- [ ] Every acceptance criterion is binary and has an implied verifier.
- [ ] Ambiguous glossary terms are resolved or listed as Open questions.
- [ ] Prompt is English, self-contained, and contains no secrets or personal data.
