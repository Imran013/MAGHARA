import { z } from 'zod';

/**
 * Narrow environment for db scripts: DATABASE_URL, APP_ENV and the optional DB_OWNER_ROLE, so migrations and seeds do not
 * need the application's full secret set. Values are never printed.
 */
const schema = z.object({
  DATABASE_URL: z.string().min(1).max(500),
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']),
  DB_OWNER_ROLE: z
    .string()
    .regex(/^[a-z_][a-z0-9_]{0,62}$/)
    .optional(),
});

export type ScriptEnv = z.output<typeof schema>;

export function parseScriptEnv(env: Readonly<Record<string, string | undefined>>): ScriptEnv {
  const result = schema.safeParse(env);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((i) => String(i.path[0])))].sort();
    throw new Error(`Invalid environment. Check: [${keys.join(', ')}] (values are not shown).`);
  }
  return result.data;
}

/**
 * Role the migrator must run as (A5 guard). Explicit DB_OWNER_ROLE wins; otherwise `mg_owner` on
 * staging/production. PGlite has no roles, and development/test databases may use any user, so
 * the guard stays off there unless DB_OWNER_ROLE is set.
 */
export function resolveOwnerRole(env: ScriptEnv): string | undefined {
  if (env.DATABASE_URL.startsWith('pglite:')) return undefined;
  if (env.DB_OWNER_ROLE) return env.DB_OWNER_ROLE;
  return env.APP_ENV === 'staging' || env.APP_ENV === 'production' ? 'mg_owner' : undefined;
}
