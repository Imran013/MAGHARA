---
name: knowledge-security
description: Find verified bug precedents for authorization, identity and permissions.
user-invocable: false
---

Name the affected trust boundary and policy. Search `../knowledge-shared/INDEX.md` by symptom. In `LESSONS.md`, compare incomplete permission decisions (LES-003, LES-018), proxy origin handling (LES-008), recovery policy (LES-017), shared capacity (LES-019) or recipient trust (LES-020).

Check the historical conditions against the current deployment. For recovery, distinguish policy at issuance from policy at completion. Verify expected access and expected denial using isolated fixtures, including absence of unintended side effects. Return only the relevant ID, evidence and remaining gap. Never copy account data, secrets or raw logs into a shared lesson.
