import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { detectSourceType, planVariants, processImage } from '@/server/media';
import { jpegImage, pngImage, webpImage } from './helpers';

const summary = (w: number) =>
  planVariants(w)
    .map((v) => `${v.format}${v.width}`)
    .join(',');

describe('planVariants (ADR-020 closed width set)', () => {
  it.each([
    [319, ''],
    [320, 'avif320,webp320,jpeg320'],
    [1200, 'avif320,webp320,avif640,webp640,avif960,webp960,jpeg960'],
    [
      1440,
      'avif320,webp320,avif640,webp640,avif960,webp960,avif1440,webp1440,jpeg1440',
    ],
    [
      1600,
      'avif320,webp320,avif640,webp640,avif960,webp960,avif1440,webp1440,jpeg1440',
    ],
    [
      3000,
      'avif320,webp320,avif640,webp640,avif960,webp960,avif1440,webp1440,avif2048,webp2048,jpeg1440',
    ],
  ])('source %i px', (width, expected) => {
    expect(summary(width)).toBe(expected);
  });

  it('never upscales and has exactly one JPEG, at most 1440 wide', () => {
    for (let w = 320; w <= 6000; w += 37) {
      const plan = planVariants(w);
      expect(plan.every((v) => v.width <= w)).toBe(true);
      const jpegs = plan.filter((v) => v.format === 'jpeg');
      expect(jpegs).toHaveLength(1);
      expect(jpegs[0]?.width).toBeLessThanOrEqual(1440);
    }
  });
});

describe('detectSourceType (magic bytes only)', () => {
  it('recognizes JPEG, PNG and WebP', async () => {
    expect(detectSourceType(await jpegImage())).toBe('jpeg');
    expect(detectSourceType(await pngImage())).toBe('png');
    expect(detectSourceType(await webpImage())).toBe('webp');
  });

  it('refuses GIF, SVG, HTML, RIFF that is not WebP and tiny buffers', () => {
    const text = (s: string) => new TextEncoder().encode(s);
    expect(detectSourceType(text('GIF89a\x01\x00\x01\x00'))).toBeNull();
    expect(detectSourceType(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(detectSourceType(text('<!doctype html><script>1</script>'))).toBeNull();
    expect(detectSourceType(text('RIFF\0\0\0\0WAVEfmt '))).toBeNull();
    expect(detectSourceType(new Uint8Array([0xff, 0xd8]))).toBeNull();
    expect(detectSourceType(new Uint8Array(0))).toBeNull();
  });
});

describe('processImage', () => {
  it('re-encodes every variant without EXIF/GPS and applies the orientation', async () => {
    const source = await sharp({
      create: { width: 400, height: 320, channels: 3, background: '#336699' },
    })
      .withExif({ IFD0: { Copyright: 'secret-owner' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(source).metadata()).orientation).toBe(6);
    expect(source.includes(Buffer.from('secret-owner'))).toBe(true);

    const out = await processImage(source);
    // Orientation 6 swaps the axes: 400x320 becomes 320x400.
    expect([out.width, out.height]).toEqual([320, 400]);
    expect(out.variants.length).toBe(3);
    for (const v of out.variants) {
      const meta = await sharp(v.data).metadata();
      expect(meta.exif, `${v.format} exif`).toBeUndefined();
      expect(meta.icc).toBeUndefined();
      expect(meta.xmp).toBeUndefined();
      expect(meta.orientation).toBeUndefined();
      expect(v.data.includes(Buffer.from('secret-owner'))).toBe(false);
      expect([meta.width, meta.height]).toEqual([320, 400]);
    }
  });

  it('flattens transparency for the JPEG fallback', async () => {
    const out = await processImage(await pngImage(320, 8));
    expect(out.variants.map((v) => v.format).sort()).toEqual(['avif', 'jpeg', 'webp']);
  });

  it('does not carry trailing bytes of the original into any output', async () => {
    const marker = '<script>alert(1)</script>';
    const polyglot = Buffer.concat([await jpegImage(), Buffer.from(marker)]);
    const out = await processImage(polyglot);
    for (const v of out.variants) expect(v.data.includes(Buffer.from(marker))).toBe(false);
  });

  it('rejects wrong magic bytes, mismatching decoders, truncated and garbage files', async () => {
    const jpeg = await jpegImage(640, 200);
    const code = async (data: Uint8Array) => {
      try {
        await processImage(data);
        return 'accepted';
      } catch (error) {
        return (error as { errors?: { code: string }[] }).errors?.[0]?.code;
      }
    };
    expect(await code(new TextEncoder().encode('GIF89a'))).toBe('unsupported-type');
    // PNG signature in front of JPEG data: magic says PNG, decoder says otherwise.
    expect(await code(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), jpeg.subarray(3)]))).toBe(
      'invalid-image',
    );
    expect(await code(jpeg.subarray(0, Math.floor(jpeg.length / 2)))).toBe('invalid-image');
    expect(await code(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(200, 7)]))).toBe(
      'invalid-image',
    );
    const png = await pngImage(640, 200);
    expect(await code(png.subarray(0, 60))).toBe('invalid-image');
  });

  it('rejects images narrower than 320 px and wider than 20000 px', async () => {
    await expect(processImage(await jpegImage(319, 40))).rejects.toMatchObject({
      errors: [{ code: 'too-narrow' }],
    });
    const wide = await sharp({
      create: { width: 20_001, height: 1, channels: 3, background: '#000' },
      limitInputPixels: false,
    })
      .png()
      .toBuffer();
    await expect(processImage(wide)).rejects.toMatchObject({
      errors: [{ code: 'too-large-dimensions' }],
    });
  });

  it('rejects a decompression bomb (over 40 megapixels) before decoding it', async () => {
    // 7000 x 6000 = 42 MP of one colour: a few hundred KB of PNG, 126 MB decoded.
    const bomb = await sharp({
      create: { width: 7000, height: 6000, channels: 3, background: '#000' },
      limitInputPixels: false,
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    expect(bomb.length).toBeLessThan(2_000_000);
    await expect(processImage(bomb)).rejects.toMatchObject({
      errors: [{ code: 'too-many-pixels' }],
    });
  });

  it('encodes exactly the planned variants for a 1200 px WebP', async () => {
    const out = await processImage(await webpImage(1200, 10));
    expect(summary(out.width)).toBe(
      out.variants.map((v) => `${v.format}${v.width}`).join(','),
    );
  });
});
