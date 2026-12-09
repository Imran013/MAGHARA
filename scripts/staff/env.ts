import { z } from 'zod';

/**
 * Narrow environment for the staff CLIs: they need the database and the admin origin (for the
 * invite link) and nothing else, so they do not require the application's full secret set.
 * Values are never printed.
 */
const origin = z
  .url()
  .max(200)
  .refine(
    (v) => {
      try {
        return new URL(v).origin === v;
      } catch {
        return false;
      }
    },
    { message: 'origin_format' },
  );

const schema = z.object({
  DATABASE_URL: z.string().min(1).max(500),
  APP_ENV: z.enum(['development', 'test', 'staging', 'production']),
  ADMIN_ORIGIN: origin,
});

export type StaffCliEnv = z.output<typeof schema>;

export function parseStaffCliEnv(env: Readonly<Record<string, string | undefined>>): StaffCliEnv {
  const result = schema.safeParse(env);
  if (!result.success) {
    const keys = [...new Set(result.error.issues.map((i) => String(i.path[0])))].sort();
    throw new Error(`Invalid environment. Check: [${keys.join(', ')}] (values are not shown).`);
  }
  return result.data;
}
