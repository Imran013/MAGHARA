---
name: knowledge-devops
description: Find verified bug precedents for CI, builds and deployments.
user-invocable: false
---

Find the earliest failing stage and the exact artifact or tool version. Search `../knowledge-shared/INDEX.md` by symptom. In `LESSONS.md` check false shell success (LES-007), CI environment drift (LES-013), a missing runtime tool (LES-015) or scanner behavior (LES-016).

Example: if a smaller image builds but fails at startup, run the real entrypoint under the runtime identity before restoring every build dependency. Confirm whether the historical mechanism still applies. Return the ID, reproduced condition and a check that distinguishes a working release from a successful build. Hand novel fixes to QA or Team Lead.
