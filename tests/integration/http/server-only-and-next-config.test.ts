import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../../next.config';

const root = process.cwd();

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Files that may omit the import (none: context.ts carries it since MG-029). */
const EXEMPT = new Set<string>();

describe('SEC-03 server-only', () => {
  const files = walk(join(root, 'src/server'))
    .map((p) => relative(root, p))
    .filter((p) => p.endsWith('.ts') && !p.endsWith('.test.ts') && !EXEMPT.has(p));

  it('finds the server modules', () => {
    expect(files.length).toBeGreaterThan(10);
  });

  it.each(files)('%s imports server-only', (file) => {
    expect(readFileSync(join(root, file), 'utf8')).toMatch(/^import 'server-only';$/m);
  });

  it('exposes no NEXT_PUBLIC_ variable anywhere in the sources', () => {
    const all = walk(join(root, 'src')).filter((p) => /\.(ts|tsx)$/.test(p));
    for (const f of all) expect(readFileSync(f, 'utf8'), f).not.toMatch(/NEXT_PUBLIC_[A-Z]/);
  });
});

describe('next.config (SEC-10, 15)', () => {
  it('hides X-Powered-By and allows no remote image optimisation', () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(nextConfig.images?.remotePatterns).toEqual([]);
  });

  it('never configures CORS headers', async () => {
    const headers = (await nextConfig.headers?.()) ?? [];
    const all = headers.flatMap((h) => h.headers.map((x) => x.key.toLowerCase()));
    expect(all.filter((k) => k.startsWith('access-control-'))).toEqual([]);
  });

  it('uses standalone output', () => {
    expect(nextConfig.output).toBe('standalone');
  });
});
