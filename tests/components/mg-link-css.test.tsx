import { globSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('text links', () => {
  it('no stylesheet draws an underline', () => {
    const files = globSync('src/**/*.css');
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/text-decoration[^;]*underline/);
    }
  });
});
