---
name: security-threat-model
description: Produce a repository-grounded threat model when explicitly requested.
---

Scope assets, actors, entry points and trust boundaries from the actual code or diagram. State assumptions and existing controls. Prioritize risks by realistic access, impact and missing protection; map each to a specific mitigation and a way to verify it. Separate open questions from findings. For an artifact use `references/prompt-template.md`; for asset/control categories see `references/security-controls-and-assets.md`.

Follow one sensitive asset through creation, storage, access and deletion. Include queues, caches, exports and operators when the data actually crosses them. Record where identity is established, how authorization reaches downstream services and what happens when policy changes mid-operation.

Example: a report is queued while a user has access and generated after membership expires. State the required policy, which component rechecks it and how a local fixture verifies that behavior. Give each material risk a control owner and residual uncertainty. Avoid assigning numeric precision without evidence.

Read `GUIDE.md` (section Risk prioritization guidance) only when the owner explicitly requested a repository threat model; otherwise do not open it.
