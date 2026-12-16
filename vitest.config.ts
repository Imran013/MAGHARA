import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** Test files that share the single real-PostgreSQL test database; keep in sync when adding one. */
const PG_SHARED_DB_FILES = [
  'tests/integration/db/pg-only.test.ts',
  'tests/integration/db/grants.pg.test.ts',
  'tests/integration/checkout/concurrency.pg.test.ts',
];

export default defineConfig({
  resolve: {
    alias: {
      '@': src('./src'),
      'server-only': src('./tests/helpers/empty-module.ts'),
    },
  },
  test: {
    environment: 'node',
    // next-intl's ESM build imports 'next/server' without an extension; Node cannot resolve that unless Vite inlines it.
    server: { deps: { inline: ['next-intl'] } },
    coverage: {
      provider: 'v8',
      include: ['src/server/**', 'src/contracts/**'],
      exclude: ['**/*.test.ts'],
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'tests/integration/**/*.test.ts'],
          exclude: [...PG_SHARED_DB_FILES, ...configDefaults.exclude],
        },
      },
      {
        // Component tests: React Testing Library in jsdom. Network is always mocked (see helpers).
        extends: true,
        test: {
          name: 'components',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx', 'tests/components/**/*.test.tsx'],
          setupFiles: [src('./tests/helpers/components-setup.ts')],
        },
      },
      {
        // Files that mutate the ONE shared real-PostgreSQL database (migrator catalog GRANTs vs
        // grants.sql, advisory lock) must not overlap: concurrent GRANTs on the same catalog row fail
        // with "tuple concurrently updated" (MG-036). Without TEST_DATABASE_URL they are skipped.
        extends: true,
        test: {
          name: 'pg-shared-db',
          include: PG_SHARED_DB_FILES,
          fileParallelism: false,
        },
      },
    ],
  },
});
