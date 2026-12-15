---
name: eas-app-stores
description: EAS builds, TestFlight and Google Play release checks.
---

Match app config, EAS project, build profile, bundle/package ID and store track. Confirm signing owner, increasing build number/version code and runtime compatibility. Check upload contents: `.easignore` supersedes `.gitignore`. Never expose credentials.

Distinguish build, upload, review and rollout. Require explicit authorization for remote actions. Submit the verified artifact by ID, not an ambiguous latest build. Report the observed store status and rollback or rollout-stop option.

**Preflight:** a preview build with another bundle identifier cannot establish production readiness. Compare resolved app config to the account, distribution profile and artifact metadata. Native module changes need a compatible binary; an over-the-air update cannot install a new native dependency.

## Monitoring

When a submission times out, inspect the existing submission and store processing state before retrying. Record the platform, build ID, intended audience and last confirmed step. See `references/testflight.md` for beta distribution or `references/play-store.md` for staged releases. Commands are examples, not permission to publish.
