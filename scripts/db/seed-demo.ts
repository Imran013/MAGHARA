import { z } from 'zod';
import { createDb } from '../../src/db/driver';
import { runSeeds } from '../../src/db/seed';
import { assertDemoSeedAllowed, seedDemoCatalog } from './demo-data/seed';

// Local-only demo catalog. Needs DATABASE_URL, APP_ENV and MEDIA_ROOT (same values as the dev server).
// Run order: `npm run db:migrate`, then `npm run db:seed:demo` (it also runs the base seeds).
// Run through `npm run db:seed:demo`, which sets the `react-server` condition for `server-only`.
const schema = z.object({
  DATABASE_URL: z.string().min(1).max(500),
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']),
  MEDIA_ROOT: z.string().min(1).max(500),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const keys = [...new Set(parsed.error.issues.map((i) => String(i.path[0])))].sort();
  console.error(`Invalid environment. Check: [${keys.join(', ')}] (values are not shown).`);
  process.exit(1);
}
const env = parsed.data;
try {
  assertDemoSeedAllowed({ appEnv: env.APP_ENV, nodeEnv: process.env.NODE_ENV });
} catch (error) {
  console.error(error instanceof Error ? error.message : 'refused');
  process.exit(1);
}

const handle = await createDb(env.DATABASE_URL, { poolMax: 1 });
try {
  const r = await seedDemoCatalog(handle.db, { mediaRoot: env.MEDIA_ROOT, log: console.log });
  // The demo discovery flow points at demo categories, so the (idempotent) seeds run after them.
  await runSeeds(handle.db, { appEnv: env.APP_ENV });
  console.log(`Demo seed done: ${JSON.stringify(r)}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'demo seed failed');
  process.exitCode = 1;
} finally {
  await handle.close();
}
