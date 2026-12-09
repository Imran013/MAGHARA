import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLIC_ADMIN_ROUTES, type RouteMeta } from '@/server/http';

/**
 * SEC-43 (first cut; MG-054 extends it to the whole admin surface): every route file under
 * src/app/api/v1/admin exports only handlers built by `defineRoute`, whose declared route template
 * matches the file path, and each is either on the explicit public allowlist or declares a
 * permission. A new admin route that forgets to declare access fails here.
 */
const ROOT = join(process.cwd(), 'src/app/api/v1/admin');
const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name === 'route.ts')
    .map((e) => join(e.parentPath, e.name));
}

describe('admin API route declarations (SEC-43)', () => {
  const files = routeFiles(ROOT);

  it('finds the staff auth routes', () => {
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  for (const file of files) {
    const template = `/api/v1/admin/${relative(ROOT, file).split(sep).slice(0, -1).join('/')}`;
    it(`${template} declares its access`, async () => {
      const mod = (await import(file)) as Record<string, unknown>;
      const handlers = Object.entries(mod).filter(([name]) => METHODS.has(name));
      expect(handlers.length).toBeGreaterThan(0);
      for (const [name, handler] of handlers) {
        const meta = (handler as { meta?: RouteMeta }).meta;
        expect(meta, `${name} must come from defineRoute`).toBeDefined();
        expect(meta?.route).toBe(template);
        if (meta?.auth === 'public') expect(PUBLIC_ADMIN_ROUTES.has(template)).toBe(true);
        else expect(meta?.permission).not.toBeNull();
      }
      // Only HTTP method handlers and Next route config may be exported.
      for (const key of Object.keys(mod)) expect(METHODS.has(key) || key === 'dynamic').toBe(true);
    });
  }

  it('the public allowlist is exactly login and invite acceptance', () => {
    expect([...PUBLIC_ADMIN_ROUTES].sort()).toEqual([
      '/api/v1/admin/auth/invite/accept',
      '/api/v1/admin/auth/login',
    ]);
  });
});
