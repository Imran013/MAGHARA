---
name: delivery-pipeline-baseline
description: Change a build image, CI gate, rollout, migration order or rollback.
---

Follow the artifact from source to deployment. Pin the toolchain and dependencies; build once and promote the same artifact. Use a minimal runtime image and least-privileged identity. Keep secrets out of image layers, caches and logs. Validate the actual entrypoint after removing tools or changing the base image.

Run cheap checks first, then tests, artifact build and the scans relevant to the change. A scanner pass does not prove the image runs. Match the scanner version and configuration used in CI. Order migrations so both old and new binaries can run during rollout. Define a health signal and rollback point; verify against a disposable environment. Publishing is a separate authorized action.

**Example:** after changing a container image, start the built digest as its production user with representative read-only mounts and disposable config. Check readiness, one real request and shutdown. A build-stage tool may be absent at runtime. Confirm the pipeline propagates a failing subprocess instead of reporting success from a subsequent formatting step.

Record artifact identity, gate results, rollout stop condition and the last compatible rollback target. If a migration makes the old binary unusable, resolve that before promotion.
