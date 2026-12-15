import 'server-only';
import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

/** Same pattern as `media_variants_storage_key_ck` (schema.md section 4). */
const KEY = /^[0-9a-f]{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(320|640|960|1440|2048)\.(avif|webp|jpg)$/;

export interface StagedFile {
  readonly key: string;
  readonly tmpPath: string;
  readonly finalPath: string;
}

/**
 * File storage under one root. Paths are built only from keys that match the schema pattern (hex,
 * UUID, fixed width and extension), and every path is re-checked to stay inside the root; no
 * user-supplied text ever reaches the file system.
 */
export class MediaStore {
  private readonly root: string;

  constructor(root: string) {
    this.root = resolve(root);
  }

  private inside(path: string): string {
    const p = resolve(path);
    if (!p.startsWith(this.root + sep)) throw new Error('media path escapes the media root');
    return p;
  }

  /** Writes every file to a private temp name; nothing is visible under its final key yet. */
  async stage(files: readonly { key: string; data: Uint8Array }[]): Promise<StagedFile[]> {
    const staged: StagedFile[] = [];
    try {
      const tmpDir = this.inside(join(this.root, '.tmp'));
      await mkdir(tmpDir, { recursive: true });
      for (const f of files) {
        if (!KEY.test(f.key)) throw new Error('invalid media storage key');
        const entry = {
          key: f.key,
          tmpPath: this.inside(join(tmpDir, `${randomUUID()}.part`)),
          finalPath: this.inside(join(this.root, f.key)),
        };
        staged.push(entry);
        await writeFile(entry.tmpPath, f.data, { flag: 'wx' });
      }
      return staged;
    } catch (error) {
      await this.discard(staged);
      throw error;
    }
  }

  /** Atomically moves staged files to their final keys (same file system, so `rename`). */
  async publish(staged: readonly StagedFile[]): Promise<void> {
    for (const f of staged) {
      await mkdir(dirname(f.finalPath), { recursive: true });
      await rename(f.tmpPath, f.finalPath);
    }
  }

  /** Removes temp and final files of a failed upload; never throws. */
  async discard(staged: readonly StagedFile[]): Promise<void> {
    await Promise.all(
      staged.flatMap((f) => [
        rm(f.tmpPath, { force: true }).catch(() => undefined),
        rm(f.finalPath, { force: true }).catch(() => undefined),
      ]),
    );
  }

  /** Best-effort removal by key (after a committed delete); orphans are swept later (ADR-009). */
  async removeKeys(keys: readonly string[]): Promise<void> {
    await Promise.all(
      keys
        .filter((k) => KEY.test(k))
        .map((k) => rm(this.inside(join(this.root, k)), { force: true }).catch(() => undefined)),
    );
  }
}
