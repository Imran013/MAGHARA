import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mediaAssets, mediaVariants, productMedia, products } from '@/db/schema';
import {
  auditRows,
  callWith,
  createMediaEnv,
  expectProblem,
  filesUnder,
  jpegImage,
  jsonRequest,
  uploadOk,
  type MediaEnv,
  type MediaJson,
} from './helpers';

let m: MediaEnv;
beforeAll(async () => {
  m = await createMediaEnv();
});
afterAll(async () => {
  await m.env.close();
});

const make = async (): Promise<MediaJson> =>
  uploadOk(m, await jpegImage(), { fields: { altAz: 'Başlanğıc', altEn: 'Start' } });
const get = (id: string, cookie = m.reader.cookie) =>
  callWith(m.routes.mediaGet, jsonRequest('GET', id, cookie), id);
const patch = (id: string, body: unknown, cookie = m.writer.cookie) =>
  callWith(m.routes.mediaPatch, jsonRequest('PATCH', id, cookie, body), id);
const del = (id: string, cookie = m.writer.cookie) =>
  callWith(m.routes.mediaDelete, jsonRequest('DELETE', id, cookie), id);
const exists = (key: string) =>
  access(join(m.env.mediaRoot, key)).then(
    () => true,
    () => false,
  );

describe('GET /admin/media/{id}', () => {
  it('returns the asset with variants and alt for a catalog.read holder, no-store', async () => {
    const created = await make();
    const res = await get(created.id);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await res.json()).toEqual(created);
  });

  it('404 for an unknown or non-uuid id; 403 without catalog.read', async () => {
    await expectProblem(await get('0198a1a4-0000-7000-8000-000000000000'), 404, 'not-found');
    await expectProblem(await get('not-a-uuid'), 422, 'validation');
    const none = await (await import('../../helpers/staff')).signedIn(m.env, 'Media Nobody', []);
    await expectProblem(await get((await make()).id, none.cookie), 403, 'forbidden');
  });
});

describe('PATCH /admin/media/{id}', () => {
  it('replaces alt text, adds and removes English, audits only that alt changed', async () => {
    const created = await make();
    const res = await patch(created.id, { alt: { az: '  Yeni mətn ', en: null } });
    expect(res.status).toBe(200);
    expect(((await res.json()) as MediaJson).alt).toEqual({ az: 'Yeni mətn', en: null });
    const again = await patch(created.id, { alt: { az: 'Yeni mətn', en: 'New text' } });
    expect(((await again.json()) as MediaJson).alt.en).toBe('New text');
    const rows = await auditRows(m, 'media.update', created.id);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.after).toEqual({ altChanged: true, locales: ['az', 'en'] });
    expect(rows[1]?.after).toEqual({ altChanged: true, locales: ['az', 'en'] });
    // Alt text itself never reaches the audit rows.
    expect(JSON.stringify(rows)).not.toMatch(/Yeni mətn|Başlanğıc|New text/);
  });

  it('keeps English when en is omitted', async () => {
    const created = await make();
    const body = (await (await patch(created.id, { alt: { az: 'Yalnız az' } })).json()) as MediaJson;
    expect(body.alt).toEqual({ az: 'Yalnız az', en: 'Start' });
  });

  it('422 on unknown keys, empty or control-character alt, missing az; nothing written', async () => {
    const created = await make();
    for (const body of [
      { alt: { az: '' } },
      { alt: { az: 'ok\u0007' } },
      { alt: { en: 'only en' } },
      { alt: { az: 'ok' }, extra: 1 },
      { alt: { az: 'a'.repeat(301) } },
      {},
    ]) {
      await expectProblem(await patch(created.id, body), 422, 'validation');
    }
    expect(await auditRows(m, 'media.update', created.id)).toHaveLength(0);
    expect(((await (await get(created.id)).json()) as MediaJson).alt.az).toBe('Başlanğıc');
  });

  it('404 for an unknown asset; 403 with catalog.read only', async () => {
    await expectProblem(
      await patch('0198a1a4-0000-7000-8000-000000000000', { alt: { az: 'x' } }),
      404,
      'not-found',
    );
    await expectProblem(
      await patch((await make()).id, { alt: { az: 'x' } }, m.reader.cookie),
      403,
      'forbidden',
    );
  });
});

describe('DELETE /admin/media/{id}', () => {
  it('removes rows and files after commit and audits the delete', async () => {
    const created = await make();
    const keys = created.variants.map((v) => v.url.replace('/media/', ''));
    expect(await Promise.all(keys.map(exists))).toEqual([true, true, true]);
    const res = await del(created.id);
    expect(res.status).toBe(204);
    expect(await Promise.all(keys.map(exists))).toEqual([false, false, false]);
    const db = m.env.handle.db;
    expect(await db.select().from(mediaAssets).where(eq(mediaAssets.id, created.id))).toHaveLength(0);
    expect(await db.select().from(mediaVariants).where(eq(mediaVariants.assetId, created.id))).toHaveLength(0);
    const rows = await auditRows(m, 'media.delete', created.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.before).toMatchObject({ mime: 'image/jpeg', variants: 3 });
    await expectProblem(await get(created.id), 404, 'not-found');
    await expectProblem(await del(created.id), 404, 'not-found');
  });

  it('409 in-use when a product references it; files, rows and audit stay untouched', async () => {
    const created = await make();
    const db = m.env.handle.db;
    const [product] = await db.insert(products).values({ kind: 'standard' }).returning();
    if (!product) throw new Error('no product');
    await db.insert(productMedia).values({ productId: product.id, mediaId: created.id });
    const p = await expectProblem(await del(created.id), 409, 'conflict');
    expect(p.errors?.[0]?.code).toBe('in-use');
    expect((await get(created.id)).status).toBe(200);
    const keys = created.variants.map((v) => v.url.replace('/media/', ''));
    expect(await Promise.all(keys.map(exists))).toEqual([true, true, true]);
    expect(await auditRows(m, 'media.delete', created.id)).toHaveLength(0);
    // Once the reference is gone the delete works.
    await db.delete(productMedia).where(eq(productMedia.mediaId, created.id));
    expect((await del(created.id)).status).toBe(204);
  });

  it('403 with catalog.read only', async () => {
    await expectProblem(await del((await make()).id, m.reader.cookie), 403, 'forbidden');
  });

  it('leaves the storage root free of stray files after all deletes', async () => {
    const files = await filesUnder(m.env.mediaRoot);
    expect(files.filter((f) => f.startsWith('.tmp/'))).toEqual([]);
  });
});
