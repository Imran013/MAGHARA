import type { Db } from '../driver';
import { discoverySeed } from './discovery';
import { deliverySeed } from './delivery';
import { assertSeedAllowed } from './guards';
import { identitySeed } from './identity';
import { platformSeed } from './platform';

export { assertDemoRow, assertSeedAllowed, DEMO_MARKER, SeedRefusedError } from './guards';

export interface SeedModule {
  readonly name: string;
  /** Must be idempotent (natural keys + ON CONFLICT). Catalog demo data arrives with M2. */
  run(db: Db): Promise<void>;
}

const SEEDS: readonly SeedModule[] = [platformSeed, identitySeed, discoverySeed, deliverySeed];

/** Runs every seed in one transaction. Throws before touching the database in production. */
export async function runSeeds(db: Db, options: { appEnv: string }): Promise<string[]> {
  assertSeedAllowed(options.appEnv);
  await db.transaction(async (tx) => {
    for (const seed of SEEDS) await seed.run(tx as unknown as Db);
  });
  return SEEDS.map((s) => s.name);
}
