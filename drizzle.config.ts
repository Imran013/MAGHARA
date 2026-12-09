import { defineConfig } from 'drizzle-kit';

/**
 * Generation only. Migrations are applied by `npm run db:migrate` (src/db/migrate.ts),
 * never by `drizzle-kit migrate` or `push` (migrations.md section 1).
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './src/db/migrations',
  casing: 'snake_case',
  strict: true,
  verbose: true,
});
