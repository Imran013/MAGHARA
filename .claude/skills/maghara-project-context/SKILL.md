---
name: maghara-project-context
description: Living record of established MAĞARA project decisions (technology stack, architecture, conventions, scope) and the current project phase. Consult DECISIONS.md before writing task prompts, proposing architecture, or choosing any technology, so settled decisions are reused and not reopened silently.
user-invocable: false
---

# MAĞARA Project Context

## Current state (update when it changes)
- Product: production-grade website with AI-powered search and a RAG system.
- Phase: engineering team setup. **No technology stack, architecture, hosting, CI provider, database, model provider, or design system has been chosen.**
- Consequence: do not assume any framework, language, database, vector store, or vendor. If a task needs one, the task must be preceded by an accepted decision in `DECISIONS.md`; otherwise report `blocked` and recommend `software-architect`.

## Rules
1. `DECISIONS.md` in this directory is the single source of truth for accepted project decisions. Other documents link to entries; they do not restate or contradict them.
2. Only the Software Architect drafts architecture/technology decisions; the Team Lead accepts them (owner approval is obtained by the Team Lead). Other agents propose decisions in their reports.
3. A decision is changed only by a new entry that supersedes the old one (old entry status becomes `Superseded by ADR-NNN`). Entries are never deleted or rewritten after acceptance, except to update the status line.
4. The Prompt Engineer checks this file before optimizing a request; the Architect checks it before proposing designs; any agent selecting a library or tool checks it first.
5. No secrets, credentials, personal data, or vendor account details in this skill.

## When a decision is needed
Typical triggers: choosing a language/framework, database or vector store, embedding/LLM provider, hosting/CI platform, API style and versioning strategy, authentication approach, design system, URL/language strategy, data retention policy, SLOs/RPO/RTO, AI crawler policy.

After a technology decision is accepted, the Skills Engineer evaluates technology-specific skills for it and updates `docs/team/agent-skill-matrix.md`.
