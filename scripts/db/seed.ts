import { createDb } from '../../src/db/driver';
import { runSeeds } from '../../src/db/seed';
import { parseScriptEnv } from './env';

let env: ReturnType<typeof parseScriptEnv>;
try {
  env = parseScriptEnv(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'invalid environment');
  process.exit(1);
}
const handle = await createDb(env.DATABASE_URL, { poolMax: 1 });
try {
  const names = await runSeeds(handle.db, { appEnv: env.APP_ENV });
  console.log(`Seeded: ${names.join(', ')}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'seed failed');
  process.exitCode = 1;
} finally {
  await handle.close();
}
