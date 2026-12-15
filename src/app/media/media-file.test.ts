import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const { readMediaFile } = await import('./media-file');

const ID = '0a1b2c3d-0000-4000-8000-000000000001';
let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'media-'));
  await mkdir(join(root, '0a'));
  await mkdir(join(root, '.tmp'));
  await writeFile(join(root, '0a', `${ID}-640.webp`), 'img');
  await writeFile(join(root, '.tmp', `${ID}-640.webp`), 'secret');
  await writeFile(join(root, '..secret'), 'x').catch(() => undefined);
});

describe('readMediaFile', () => {
  it('serves a stored key with its content type', async () => {
    const file = await readMediaFile(root, ['0a', `${ID}-640.webp`]);
    expect(file?.contentType).toBe('image/webp');
    expect(Buffer.from(file!.data).toString()).toBe('img');
  });

  it('returns null for a missing file', async () => {
    expect(await readMediaFile(root, ['0b', `${ID}-640.webp`])).toBeNull();
  });

  it.each([
    [['..', 'etc', 'passwd']],
    [['0a', '..', '0a', `${ID}-640.webp`]],
    [['0a', '%2e%2e', 'x']],
    [['', 'etc', 'passwd']],
    [['/etc/passwd']],
    [['.tmp', `${ID}-640.webp`]],
    [['0a', `${ID}-640.webp.exe`]],
    [['0a', `${ID}-640.svg`]],
    [['0a', `${ID}-640.webp\0.jpg`]],
    [[]],
  ])('denies %j', async (segments) => {
    expect(await readMediaFile(root, segments)).toBeNull();
  });
});
