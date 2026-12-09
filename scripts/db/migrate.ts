import { createDb } from '../../src/db/driver';
import { runMigrations } from '../../src/db/migrate';
import { parseScriptEnv, resolveOwnerRole } from './env';

let env: ReturnType<typeof parseScriptEnv>;
try {
  env = parseScriptEnv(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'invalid environment');
  process.exit(1);
}
const ownerRole = resolveOwnerRole(env);
const handle = await createDb(env.DATABASE_URL, { poolMax: 1 });
try {
  const result = await runMigrations(handle, {
    ...(ownerRole ? { ownerRole } : {}),
    log: (l) => console.log(l),
  });
  console.log(
    result.applied.length === 0
      ? `Up to date (${result.alreadyApplied} migrations already applied).`
      : `Applied ${result.applied.length} migration(s): ${result.applied.join(', ')}`,
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : 'migration failed');
  process.exitCode = 1;
} finally {
  await handle.close();
}
