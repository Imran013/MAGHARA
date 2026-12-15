---
name: knowledge-frontend
description: Find verified bug precedents for client state, rendering and browser behavior.
user-invocable: false
---

Reproduce the route, browser state and timing first. Search `../knowledge-shared/INDEX.md` by symptom and framework. In `LESSONS.md`, compare route rewrites and excessive prefetch (LES-012), pre-hydration form behavior (LES-021) or URL fragments during remount (LES-022).

For a failure seen only on refresh, compare a cold visit with in-app navigation. Check the initial HTML before hydration and the resulting behavior after scripts start. A historical workaround is evidence only for the stated conditions. Report the ID, current version, reproduction and regression check. Return newly confirmed fixes to QA or Team Lead.
