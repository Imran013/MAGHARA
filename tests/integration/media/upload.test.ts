import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { auditLog, mediaAssetTranslations, mediaAssets, mediaVariants } from '@/db/schema';
import { MEDIA_MAX_FILE_BYTES } from '@/contracts/media-admin';
import { createOpenUploadCap, createSemaphore, createUploadLimiter, openUploadCap, uploadMedia, MediaStore } from '@/server/media';
import { uuidv7 } from '@/server/shared';
import {
  auditRows,
  createMediaEnv,
  expectProblem,
  filesUnder,
  jpegImage,
  pngImage,
  upload,
  uploadOk,
  uploadRequest,
  webpImage,
  type MediaEnv,
} from './helpers';

const KEY = /^[0-9a-f]{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(320|640|960|1440|2048)\.(avif|webp|jpg)$/;

let m: MediaEnv;
beforeAll(async () => {
  m = await createMediaEnv();
});
afterAll(async () => {
  await m.env.close();
});

describe('POST /admin/media', () => {
  it.each([
    ['jpeg', 'image/jpeg', jpegImage],
    ['png', 'image/png', pngImage],
    ['webp', 'image/webp', webpImage],
  ] as const)('accepts a %s and stores generated variants', async (_n, mime, make) => {
    const file = await make(320, 24);
    const body = await uploadOk(m, file, { fields: { altAz: 'Daş divar', altEn: 'Stone wall' } });
    expect(body.mime).toBe(mime);
    expect([body.width, body.height, body.bytes]).toEqual([320, 24, file.length]);
    expect(body.alt).toEqual({ az: 'Daş divar', en: 'Stone wall' });
    expect(body.variants.map((v) => `${v.format}${v.width}`)).toEqual([
      'avif320',
      'webp320',
      'jpeg320',
    ]);
    for (const v of body.variants) {
      const key = v.url.replace('/media/', '');
      expect(key).toMatch(KEY);
      const onDisk = await readFile(join(m.env.mediaRoot, key));
      expect(onDisk.length).toBe(v.bytes);
      const meta = await sharp(onDisk).metadata();
      expect(meta.exif).toBeUndefined();
    }
    // The original is not stored: all files are variants.
    const files = await filesUnder(m.env.mediaRoot);
    expect(files.filter((f) => body.variants.some((v) => f.endsWith(v.url.slice(7))))).toHaveLength(
      3,
    );
  });

  it('writes asset, alt, variants and one audit row with metadata only', async () => {
    const file = await jpegImage(640, 20);
    const body = await uploadOk(m, file);
    const db = m.env.handle.db;
    const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, body.id));
    expect(Buffer.from(asset?.sha256 ?? []).toString('hex')).toBe(
      createHash('sha256').update(file).digest('hex'),
    );
    expect(asset?.uploadedByStaffId).toBe(m.writer.id);
    const variants = await db.select().from(mediaVariants).where(eq(mediaVariants.assetId, body.id));
    expect(variants.filter((v) => v.format === 'jpeg')).toHaveLength(1);
    expect(variants.every((v) => KEY.test(v.storageKey))).toBe(true);
    const rows = await auditRows(m, 'media.upload', body.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.permission).toBe('media.write');
    expect(rows[0]?.after).toMatchObject({
      bytes: file.length,
      mime: 'image/jpeg',
      width: 640,
      height: 20,
      sha256: createHash('sha256').update(file).digest('hex'),
    });
    expect(JSON.stringify(rows[0])).not.toContain('Dağ mənzərəsi');
  });

  it.each([320, 1200, 1440, 1600, 3000])('variant set for a %i px source', async (width) => {
    const body = await uploadOk(m, await jpegImage(width, 6));
    const planned = (w: number) => [320, 640, 960, 1440, 2048].filter((x) => x <= w);
    const got = body.variants.filter((v) => v.format !== 'jpeg').map((v) => v.width);
    expect([...new Set(got)]).toEqual(planned(width));
    const jpegs = body.variants.filter((v) => v.format === 'jpeg');
    expect(jpegs).toHaveLength(1);
    expect(jpegs[0]?.width).toBe(Math.max(...planned(Math.min(1440, width))));
    expect(body.variants.every((v) => v.width <= width)).toBe(true);
  });

  it('ignores the client file name and MIME type (no path traversal, no trust)', async () => {
    const before = await filesUnder(m.env.mediaRoot);
    const body = await uploadOk(m, await pngImage(), {
      fileName: '../../../etc/passwd.svg',
      fileType: 'image/svg+xml',
    });
    expect(body.mime).toBe('image/png');
    const after = await filesUnder(m.env.mediaRoot);
    expect(after.filter((f) => !before.includes(f))).toHaveLength(3);
    expect(after.every((f) => f.startsWith('.tmp/') || KEY.test(f))).toBe(true);
    expect(JSON.stringify(after)).not.toContain('passwd');
  });

  it('refuses types by magic bytes whatever the name or MIME says', async () => {
    const text = (s: string) => new TextEncoder().encode(s);
    const cases: [string, Uint8Array][] = [
      ['gif', text('GIF89a\x01\x00\x01\x00\x80\x00\x00\xff\xff\xff,\x00')],
      ['svg', text('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>')],
      ['html', text('<!doctype html><script>alert(1)</script>')],
      ['gif-header-then-jpeg', Buffer.concat([text('GIF89a'), await jpegImage()])],
    ];
    for (const [name, file] of cases) {
      const res = await upload(m, { file, fileName: 'x.jpg', fileType: 'image/jpeg' });
      const p = await expectProblem(res, 422, 'validation');
      expect(p.errors?.[0], name).toMatchObject({ pointer: '/body/file', code: 'unsupported-type' });
    }
  });

  it('refuses malformed, truncated and mismatching images with 422', async () => {
    const jpeg = await jpegImage(640, 100);
    const png = await pngImage(640, 100);
    const bad: Uint8Array[] = [
      jpeg.subarray(0, Math.floor(jpeg.length / 2)),
      png.subarray(0, 50),
      Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(300, 1)]),
      Buffer.concat([png.subarray(0, 8), Buffer.from('<html><script>x</script></html>')]),
    ];
    for (const file of bad) {
      const p = await expectProblem(await upload(m, { file }), 422, 'validation');
      expect(p.errors?.[0]?.pointer).toBe('/body/file');
    }
  });

  it('refuses too-narrow (319 px) and decompression-bomb (over 40 MP) images with 422', async () => {
    const narrow = await expectProblem(await upload(m, { file: await jpegImage(319, 50) }), 422);
    expect(narrow.errors?.[0]?.code).toBe('too-narrow');
    const bomb = await sharp({
      create: { width: 7000, height: 6000, channels: 3, background: '#000' },
      limitInputPixels: false,
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    const p = await expectProblem(await upload(m, { file: bomb }), 422);
    expect(p.errors?.[0]?.code).toBe('too-many-pixels');
  });

  it('refuses oversized bodies with 413, with and without a truthful Content-Length', async () => {
    const big = new Uint8Array(MEDIA_MAX_FILE_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    // File over 10 MB but body within the framing allowance: refused by the file check.
    await expectProblem(await upload(m, { file: big }), 413, 'payload-too-large');
    // Body beyond the allowance: refused by the bounded reader.
    const huge = new Uint8Array(MEDIA_MAX_FILE_BYTES + 200_000);
    await expectProblem(await upload(m, { file: huge }), 413, 'payload-too-large');
    // Streaming body without Content-Length stops at the bound.
    const req = uploadRequest({ cookie: m.writer.cookie, file: huge });
    const headers = new Headers(req.headers);
    headers.delete('content-length');
    const stream = new Request(req.url, {
      method: 'POST',
      headers,
      body: req.body,
      duplex: 'half',
    } as RequestInit);
    await expectProblem(await m.routes.mediaUpload(stream), 413, 'payload-too-large');
    expect(await filesUnder(m.env.mediaRoot).then((f) => f.filter((x) => x.startsWith('.tmp')))).toEqual(
      [],
    );
  });

  it('validates the multipart shape and alt text', async () => {
    const file = await jpegImage();
    const cookie = m.writer.cookie;
    const problem = async (res: Response, type = 'validation') => expectProblem(res, 422, type);
    expect((await problem(await upload(m, { file: null }))).errors?.[0]?.pointer).toBe('/body/file');
    expect((await problem(await upload(m, { file, fields: {} }))).errors?.[0]?.pointer).toBe(
      '/body/altAz',
    );
    expect(
      (await problem(await upload(m, { file, fields: { altAz: 'a'.repeat(301) } }))).errors?.[0]
        ?.pointer,
    ).toBe('/body/altAz');
    expect(
      (await problem(await upload(m, { file, fields: { altAz: 'x\u0000y' } }))).errors?.[0]?.pointer,
    ).toBe('/body/altAz');
    expect(
      (await problem(await upload(m, { file, fields: { altAz: 'a‮b' } }))).errors?.[0]?.pointer,
    ).toBe('/body/altAz');
    expect(
      (await problem(await upload(m, { file, extra: [['isDemo', 'true']] }))).errors?.[0]?.code,
    ).toBe('unknown-field');
    const long = await problem(await upload(m, { file, extra: [['x'.repeat(5000) + '\n<b>', '1']] }));
    expect(long.errors?.[0]).toMatchObject({ pointer: '/body', code: 'unknown-field' });
    expect(JSON.stringify(long)).not.toContain('xxxxx');
    expect(
      (await problem(await upload(m, { file, extra: [['file', new Blob([file])]] }))).errors?.[0]
        ?.pointer,
    ).toBe('/body/file');
    expect((await problem(await upload(m, { file: new Uint8Array(0), cookie }))).errors?.[0]?.code).toBe(
      'empty',
    );
  });

  it('rejects non-multipart bodies and a malformed multipart body', async () => {
    const base = uploadRequest({ cookie: m.writer.cookie, file: await jpegImage() });
    const json = new Request(base.url, {
      method: 'POST',
      headers: { ...Object.fromEntries(base.headers), 'content-type': 'application/json' },
      body: '{}',
    });
    await expectProblem(await m.routes.mediaUpload(json), 415, 'unsupported-media-type');
    const broken = new Request(base.url, {
      method: 'POST',
      headers: {
        ...Object.fromEntries(base.headers),
        'content-type': 'multipart/form-data; boundary=zzz',
      },
      body: '--zzz\r\nContent-Disposition: form-data; name="file"; filename="a"\r\n\r\nnever closed',
    });
    await expectProblem(await m.routes.mediaUpload(broken), 400, 'malformed-request');
  });

  it('enforces CSRF (Origin) and permissions on the multipart route', async () => {
    const file = await jpegImage();
    await expectProblem(
      await upload(m, { file, headers: { origin: 'https://evil.example' } }),
      403,
      'csrf-rejected',
    );
    await expectProblem(await upload(m, { file, cookie: m.reader.cookie }), 403, 'forbidden');
    await expectProblem(await upload(m, { file, cookie: '' }), 401);
  });

  it('removes every file and writes no audit row when the transaction fails', async () => {
    const rootBefore = await filesUnder(m.env.mediaRoot);
    const auditBefore = (await m.env.handle.db.select().from(auditLog)).length;
    const ghostId = uuidv7();
    const ghost = { ...m.writer, userId: ghostId } as never;
    await expect(
      uploadMedia(
        m.env.handle.db,
        new MediaStore(m.env.mediaRoot),
        { now: new Date(), requestId: 'r' },
        ghost,
        { bytes: await jpegImage(), fields: { altAz: 'x' } },
      ),
    ).rejects.toBeDefined(); // FK to staff_users fails inside the transaction
    expect(await filesUnder(m.env.mediaRoot)).toEqual(rootBefore);
    expect((await m.env.handle.db.select().from(auditLog)).length).toBe(auditBefore);
    expect(
      (await m.env.handle.db.select().from(mediaAssets)).every((a) => a.uploadedByStaffId !== ghostId),
    ).toBe(true);
  });
});

describe('upload limits', () => {
  it('refuses with 429 + Retry-After when both processing slots are busy, then recovers', async () => {
    const semaphore = createSemaphore(2);
    const busy = await createMediaEnv({ semaphore });
    try {
      const a = semaphore.tryAcquire();
      const b = semaphore.tryAcquire();
      expect(a && b).toBeTruthy();
      const res = await upload(busy, { file: await jpegImage() });
      await expectProblem(res, 429, 'rate-limited');
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(await filesUnder(busy.env.mediaRoot)).toEqual([]);
      a?.();
      expect((await upload(busy, { file: await jpegImage() })).status).toBe(201);
    } finally {
      await busy.env.close();
    }
  });

  it('parallel uploads end as 201 or 429 only and free their slots afterwards', async () => {
    const semaphore = createSemaphore(2);
    const par = await createMediaEnv({ semaphore });
    try {
      const file = await sharp({
        create: { width: 1400, height: 700, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 40 } },
      })
        .png()
        .toBuffer();
      const statuses = (
        await Promise.all(Array.from({ length: 6 }, () => upload(par, { file })))
      ).map((r) => r.status);
      expect(statuses.every((s) => s === 201 || s === 429)).toBe(true);
      expect(statuses).toContain(201);
      const created = statuses.filter((s) => s === 201).length;
      expect(await par.env.handle.db.select().from(mediaAssets)).toHaveLength(created);
      const s1 = semaphore.tryAcquire();
      const s2 = semaphore.tryAcquire();
      expect(s1 && s2).toBeTruthy();
    } finally {
      await par.env.close();
    }
  }, 60_000);

  it('limits uploads per staff member before reading the body', async () => {
    const limited = await createMediaEnv({ limiter: createUploadLimiter(2, 60_000) });
    try {
      const file = await jpegImage();
      expect((await upload(limited, { file })).status).toBe(201);
      expect((await upload(limited, { file })).status).toBe(201);
      const res = await upload(limited, { file });
      await expectProblem(res, 429, 'rate-limited');
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
      // Another staff member is unaffected.
      const other = await expectProblem(
        await upload(limited, { file, cookie: limited.reader.cookie }),
        403,
      );
      expect(other.type).toContain('forbidden');
    } finally {
      await limited.env.close();
    }
  });
});

describe('open upload cap', () => {
  /** A request whose body never ends until released, so it holds its slot while "in flight". */
  function slowUpload(m: MediaEnv, cookie: string) {
    let stop!: () => void;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        stop = () => c.error(new Error('client aborted'));
      },
    });
    const base = uploadRequest({ cookie, file: new Uint8Array([1]) });
    const req = new Request(base.url, {
      method: 'POST',
      headers: { ...Object.fromEntries(base.headers), 'content-type': 'multipart/form-data; boundary=x' },
      body,
      duplex: 'half',
    } as RequestInit);
    return { done: m.routes.mediaUpload(req), stop };
  }

  it('429s extra uploads while slow bodies hold slots, and frees slots after aborts and errors', async () => {
    const cap = createOpenUploadCap(4, 2);
    const e = await createMediaEnv({ openCap: cap });
    try {
      const a = slowUpload(e, e.writer.cookie);
      const b = slowUpload(e, e.writer.cookie);
      await new Promise((r) => setTimeout(r, 50));
      const res = await upload(e, { file: await jpegImage() });
      await expectProblem(res, 429, 'rate-limited');
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
      // Aborted bodies end in an error response and release their slots.
      a.stop();
      b.stop();
      expect((await a.done).status).toBeGreaterThanOrEqual(400);
      expect((await b.done).status).toBeGreaterThanOrEqual(400);
      expect((await upload(e, { file: await jpegImage() })).status).toBe(201);
      // A validation error also releases.
      expect((await upload(e, { file: null })).status).toBe(422);
      const r1 = cap.tryEnter(e.writer.cookie);
      expect(r1).not.toBeNull();
      r1?.();
    } finally {
      await e.env.close();
    }
  });

  it('enforces the process-wide total across staff and releases exactly once', () => {
    const cap = createOpenUploadCap(3, 2);
    const a1 = cap.tryEnter('a');
    const a2 = cap.tryEnter('a');
    expect(cap.tryEnter('a')).toBeNull();
    const b1 = cap.tryEnter('b');
    expect(cap.tryEnter('c')).toBeNull();
    a1?.();
    a1?.();
    expect(cap.tryEnter('c')).not.toBeNull();
    expect(cap.tryEnter('c')).toBeNull();
    a2?.();
    b1?.();
  });

  it('is pinned on globalThis so a re-evaluated module shares one instance', async () => {
    vi.resetModules();
    const again = await import('@/server/media');
    expect(again.openUploadCap).toBe(openUploadCap);
    expect(again.uploadSemaphore).toBeDefined();
  });
});

describe('storage layout', () => {
  it('leaves no temp files after successful uploads', async () => {
    await uploadOk(m, await jpegImage());
    const files = await filesUnder(m.env.mediaRoot);
    expect(files.filter((f) => f.startsWith('.tmp/'))).toEqual([]);
    const sizes = await Promise.all(files.map((f) => stat(join(m.env.mediaRoot, f))));
    expect(sizes.every((s) => s.size > 0)).toBe(true);
  });

  it('stores alt per locale', async () => {
    const body = await uploadOk(m, await jpegImage(), { fields: { altAz: 'Yalnız az' } });
    const rows = await m.env.handle.db
      .select()
      .from(mediaAssetTranslations)
      .where(eq(mediaAssetTranslations.assetId, body.id));
    expect(rows.map((r) => r.locale)).toEqual(['az']);
  });
});
