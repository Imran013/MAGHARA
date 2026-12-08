# ADR-002 — Node.js 26, TypeScript 6.0, Next.js 16, React 19, npm

- Status: Proposed · Date: 2026-12-08 · Task: MG-012 · Deciders: software-architect (Team Lead to accept)

## Context
Need SSR for SEO and performance, a rich interactive UI (box builder, discovery, admin editors), one language across UI/API/jobs/tests, and tooling that installs entirely from the npm registry (the sandbox allows npm/PyPI/GitHub only). Dev machine has Node 26 and npm; pnpm is not installed.

## Options
1. **Next.js 16 (App Router) + React 19 + TypeScript.** Mature SSR/streaming, Server Components reduce client JS, built-in image/font handling, largest ecosystem; native binaries (SWC, sharp, lightningcss) ship as npm optional packages. Cons: framework churn, caching semantics need care.
2. React Router 7 (framework mode). Simpler data model, good progressive enhancement; smaller e-commerce ecosystem.
3. SvelteKit. Lean bundles; smaller ecosystem; different component model from team skills.
4. Django 5 + HTMX (Python). Excellent admin/ORM/auth; but the brief requires a fully designed custom admin, two languages for an interactive storefront, weaker typed contract sharing.
5. Astro + islands. Excellent for content sites; app-like admin and checkout need a second framework.

## Decision
- Runtime **Node.js 26** (Active LTS), `engines: { "node": ">=26 <27" }`, `.nvmrc` = `26`.
- **TypeScript 6.0.3**, `strict: true`, `noUncheckedIndexedAccess: true`. TypeScript 7.x (native) is deferred: `typescript-eslint` 8.75 and `eslint-config-next` 16.5 declare `typescript <6.1.0`.
- **Next.js 16.5.1**, App Router, `output: 'standalone'`, `proxy.ts` (Node runtime), Turbopack, `NEXT_TELEMETRY_DISABLED=1`. **React 19.3.1**. No Server Actions (ADR-004).
- **npm 11** with committed lockfile and `save-exact=true` in the project `.npmrc` (no credentials in it).
- **ESLint 9.39.5** (flat config, `eslint-config-next` 16.5.1 incl. jsx-a11y) — ESLint 10 deferred because `eslint-plugin-react` peers `^9.7`. **Prettier 3.10.2**. **tsx 4.23.15** for scripts.

## Consequences
- + One language end to end; contract types shared between handlers and client code.
- + Everything installs from registry.npmjs.org; no extra hosts for builds (fonts self-hosted; `next/font/google` forbidden).
- − Next.js majors arrive yearly; upgrades are planned tasks. No experimental flags except Cache Components (overview §11).
- Skills needed: Next.js App Router, React 19, TypeScript (see `skill-gaps.md`).

## Revisit when
typescript-eslint supports TS 7 (then upgrade), or Next.js caching/runtime changes break the service-layer pattern.
