# MAĞARA

Azerbaijani-language online store for men's gifts and gift boxes. Single Next.js 16 app (App Router, REST `/api/v1`) on Node 26 with TypeScript strict and Zod 4. Architecture: `docs/architecture/overview.md`; layout and import boundaries: `docs/architecture/repo-structure.md`.

## Quick start

```bash
nvm use            # Node 26 (.nvmrc)
npm ci
cp .env.example .env   # then fill in real values; never commit .env
npm run lint
npm run typecheck
npm test
npm run build
```

Other scripts (`db:*`, `test:e2e`, `api:*`, ...) print a "not implemented in M0" message until their owning tasks land.

## Conventions

- Configuration is read only in `src/server/config.ts`; startup fails with the list of missing or invalid keys (never values).
- API errors are RFC 9457 `application/problem+json` with a `requestId`; route handlers use `defineRoute` from `@/server/http`.
- Money is integer qəpik; Azerbaijani text goes through `normalizeAz` / `slugifyAz` in `src/server/shared`.
