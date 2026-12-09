import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDb } from '../../src/db/driver';
import { parseScriptEnv, resolveOwnerRole } from './env';

/** Applies scripts/db/grants.sql as the owner role (idempotent). Needs real PostgreSQL. */
let env: ReturnType<typeof parseScriptEnv>;
try {
  env = parseScriptEnv(process.env);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'invalid environment');
  process.exit(1);
}
if (env.DATABASE_URL.startsWith('pglite:')) {
  console.error('db:grants needs PostgreSQL (roles do not exist on PGlite).');
  process.exit(1);
}
const handle = await createDb(env.DATABASE_URL, { poolMax: 1 });
const conn = await handle.runner();
try {
  const [row] = await conn.run('SELECT current_user AS u, session_user AS s');
  const owner = resolveOwnerRole(env) ?? 'mg_owner';
  if (row?.u !== owner || row?.s !== owner) {
    throw new Error(`Refusing to apply grants as "${String(row?.u)}"; expected "${owner}".`);
  }
  await conn.run('SET statement_timeout = 0');
  await conn.run(readFileSync(fileURLToPath(new URL('./grants.sql', import.meta.url)), 'utf8'));
  console.log('Grants applied.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'applying grants failed');
  process.exitCode = 1;
} finally {
  await conn.release(true).catch(() => undefined);
  await handle.close();
}
