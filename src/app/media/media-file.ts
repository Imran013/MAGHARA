import 'server-only';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  avif: 'image/avif',
  webp: 'image/webp',
  jpg: 'image/jpeg',
};

/** Same shape as the stored keys (`MediaStore`): `ab/<uuid>-<width>.<ext>`; nothing else is served. */
const KEY =
  /^[0-9a-f]{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(320|640|960|1440|2048)\.(avif|webp|jpg)$/;

export interface MediaFile {
  readonly data: Uint8Array;
  readonly contentType: string;
}

/**
 * Dev-only reader for `/media/<key>` (production serves the same files from Caddy). The segments
 * must join into a stored-key shape, and the resolved path must stay inside the root. `.tmp/`,
 * `..`, absolute and encoded paths fail the key pattern. Returns null for anything not servable.
 */
export async function readMediaFile(
  root: string,
  segments: readonly string[],
): Promise<MediaFile | null> {
  const key = segments.join('/');
  const match = KEY.exec(key);
  if (!match) return null;
  const base = resolve(root);
  const path = resolve(base, key);
  if (!path.startsWith(base + sep)) return null;
  try {
    return { data: await readFile(path), contentType: TYPES[match[2] as string] as string };
  } catch {
    return null;
  }
}
