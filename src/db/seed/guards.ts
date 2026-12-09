export const DEMO_MARKER = '[DEMO]';

export class SeedRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SeedRefusedError';
  }
}

/** Seeding is forbidden in production, and only known environments are accepted. */
export function assertSeedAllowed(appEnv: string): void {
  if (appEnv === 'production') {
    throw new SeedRefusedError('Refusing to seed: APP_ENV=production.');
  }
  if (!['development', 'test', 'staging'].includes(appEnv)) {
    throw new SeedRefusedError('Refusing to seed: APP_ENV is not a known non-production value.');
  }
}

/** Every row of an `is_demo` table written by a seed must be flagged and visibly marked. */
export function assertDemoRow(
  table: string,
  row: { readonly isDemo: boolean; readonly azName: string },
): void {
  if (!row.isDemo) throw new SeedRefusedError(`Seed row for ${table} must set is_demo = true.`);
  if (!row.azName.includes(DEMO_MARKER)) {
    throw new SeedRefusedError(`Seed row for ${table} must contain ${DEMO_MARKER} in its name.`);
  }
}
