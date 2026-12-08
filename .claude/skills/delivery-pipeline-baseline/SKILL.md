---
name: delivery-pipeline-baseline
description: Platform-agnostic baseline for MAĞARA containers, CI/CD, and production deployment - Dockerfile hardening, reproducible builds, pipeline stages and quality/security gates, artifact promotion, configuration and secrets, migration ordering, progressive rollout and rollback, and minimum observability. Use when writing or reviewing Dockerfiles, compose files, CI workflows, deployment configuration, or release procedures.
---

# Delivery Pipeline Baseline

CI provider, registry, and hosting platform are chosen by ADR (`maghara-project-context`). These rules apply to whichever is chosen. Security review of pipeline changes: recommend `security-engineer` (see `owasp-security` → config-and-supply-chain reference).

## 1. Container images

- Multi-stage builds: build tools and dev dependencies stay in the builder stage; the runtime stage contains only the app and its runtime.
- Minimal, maintained base image; pin it by digest (`image@sha256:...`) and update via automated PRs, not by floating tags.
- Install dependencies from lockfiles with frozen/locked mode; copy lockfiles before source to keep layer caching effective.
- Run as a non-root user with a fixed UID; no `sudo`, no package managers needed at runtime; read-only root filesystem where possible, writable paths explicitly mounted.
- Never place secrets in `ARG`, `ENV`, or files in layers; use build-secret mounts for build-time credentials and runtime injection for runtime secrets.
- Maintain `.dockerignore` (exclude `.git`, `.env*`, local data, test artifacts, `node_modules`/virtualenvs if rebuilt).
- Exec-form `ENTRYPOINT`/`CMD`; the process handles `SIGTERM` for graceful shutdown (drain in-flight requests, finish/stop jobs) within the platform's grace period.
- One main process per container. Expose health endpoints: liveness (process alive, no dependency checks) and readiness (can serve: dependencies reachable, migrations compatible).
- Label images with source commit SHA and build time (OCI labels).

## 2. Local environment

- One command brings up the stack (e.g. compose) with the same images/versions as CI. Data stores use named volumes and seed/fixture scripts with synthetic data only.
- `.env.example` documents every variable with safe placeholder values; real `.env` files are git-ignored.

## 3. CI pipeline stages (fail fast, in order)

1. **Static**: format check, lint, type check, secret scan on the diff.
2. **Test**: unit → integration (real dependencies in containers) → contract tests; publish coverage and test reports.
3. **Build**: build image once per commit; tag with the commit SHA (never only `latest`).
4. **Scan**: dependency (SCA) vulnerability scan, SAST, container image scan, license check; generate SBOM.
5. **Quality gates** (where applicable): accessibility and performance budgets on preview builds, `rag-evaluation` regression gate for AI pipeline changes, API breaking-change check.
6. **Publish**: push image + SBOM; sign/attest provenance when the platform supports it.
7. **Deploy**: promote the same digest through environments.

Rules:
- Required checks are enforced on the main branch; no direct pushes.
- Pin third-party CI actions/plugins to a full commit SHA; review updates.
- CI credentials are least-privilege and short-lived (OIDC/workload identity to the cloud provider instead of long-lived keys). Untrusted PR code never runs with access to deployment secrets.
- Cache dependencies keyed by lockfile hash; never cache secrets or build outputs across trust boundaries.
- Pipelines are deterministic: same commit → same artifact; flaky tests are quarantined with a ticket, not retried silently.

## 4. Configuration and secrets

- Build once, configure per environment through environment variables or mounted config; no environment-specific images.
- Secrets live in the chosen secrets manager; injected at runtime; rotated on a schedule and immediately on exposure. Applications fail fast at startup when required config is missing or invalid.
- Never print config or environment in logs or CI output.

## 5. Releases and database migrations

- Migrations run as a separate, explicit step before (expand) or after (contract) the app rollout, following `database-engineering-practices`. Each release must be compatible with the schema before and after its migration.
- Progressive rollout (rolling, blue-green, or canary per ADR) gated by readiness checks and post-deploy smoke tests; automatic rollback on failed health/smoke or SLO burn.
- Rollback = redeploy the previous image digest. Keep the last N releases deployable. Data migrations need a forward-fix plan because schema rollback is often impossible.
- Feature flags decouple deploy from release for risky features (e.g. new ranking model); flags have owners and removal dates.
- Every production deploy is traceable: commit SHA, image digest, who/what triggered it, migration ids.

## 6. Minimum observability before go-live

- Structured JSON logs with request id/trace id; no secrets or personal data.
- RED metrics per service (rate, errors, duration p50/p95/p99), plus AI-specific: tokens, cost, retrieval/LLM latency per stage, zero-result rate.
- Distributed tracing across frontend → API → retrieval → LLM.
- Alerts on SLO burn rate and on error spikes, each linked to a runbook (`documentation-conventions`).
- Backups and restore drills monitored (see `database-engineering-practices`).

## 7. Review checklist

- [ ] Image: multi-stage, digest-pinned base, non-root, no secrets in layers, health endpoints, graceful shutdown.
- [ ] Lockfile-based reproducible install; SBOM and scans produced.
- [ ] CI actions pinned by SHA; least-privilege, short-lived credentials; no secrets exposed to untrusted PRs.
- [ ] Same artifact promoted across environments; config externalized.
- [ ] Migration ordering compatible with rollout; rollback path verified.
- [ ] Logs/metrics/traces/alerts in place for the changed service.
