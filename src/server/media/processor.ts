import 'server-only';
import sharp, { type Metadata } from 'sharp';
import {
  MEDIA_MAX_PIXELS,
  MEDIA_MIN_WIDTH,
  MEDIA_VARIANT_WIDTHS,
  type MediaVariantFormat,
} from '@/contracts/media-admin';
import { AppError } from '../shared';

// Untrusted-input pipeline (ADR-020). One libvips thread per job and no operation cache: memory
// stays bounded by the upload semaphore, not by sharp internals.
sharp.concurrency(1);
sharp.cache(false);

export type SourceType = 'jpeg' | 'png' | 'webp';
const MIME: Readonly<Record<SourceType, string>> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** Largest edge accepted by `media_assets_width_ck` / `media_assets_height_ck`. */
const MAX_EDGE = 20_000;

const fileError = (code: string, detail: string) =>
  new AppError('validation', detail, [
    { pointer: '/body/file', code, message: 'Şəkil faylı düzgün deyil.' },
  ]);

const tooManyPixels = () =>
  fileError('too-many-pixels', 'The image has too many pixels (limit 40 megapixels).');

/**
 * Type by magic bytes only; the client MIME type and file name are never consulted. WebP needs both
 * the RIFF header and the `WEBP` form type at offset 8.
 */
export function detectSourceType(b: Uint8Array): SourceType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (
    b.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)
  ) {
    return 'png';
  }
  if (
    b.length >= 12 &&
    [0x52, 0x49, 0x46, 0x46].every((v, i) => b[i] === v) &&
    [0x57, 0x45, 0x42, 0x50].every((v, i) => b[8 + i] === v)
  ) {
    return 'webp';
  }
  return null;
}

export interface VariantPlan {
  readonly width: number;
  readonly format: MediaVariantFormat;
}

/**
 * Variant set for a source width (ADR-020 clarification): AVIF and WebP at every closed-set width
 * not above the source (never upscale), and one JPEG at the largest allowed width not above
 * min(1440, source width).
 */
export function planVariants(sourceWidth: number): VariantPlan[] {
  const widths = MEDIA_VARIANT_WIDTHS.filter((w) => w <= sourceWidth);
  if (widths.length === 0) return [];
  const jpegWidth = Math.max(...widths.filter((w) => w <= 1440));
  return [
    ...widths.flatMap((width): VariantPlan[] => [
      { width, format: 'avif' },
      { width, format: 'webp' },
    ]),
    { width: jpegWidth, format: 'jpeg' },
  ];
}

export interface EncodedVariant extends VariantPlan {
  readonly data: Buffer;
}

export interface ProcessedImage {
  readonly mime: string;
  /** Dimensions after auto-rotation. */
  readonly width: number;
  readonly height: number;
  readonly variants: EncodedVariant[];
}

const open = (input: Uint8Array) =>
  sharp(input, { limitInputPixels: MEDIA_MAX_PIXELS, failOn: 'warning', animated: false });

/**
 * Validates and re-encodes an uploaded image. The original is never returned: every output is a new
 * encode with orientation applied and all metadata (EXIF, GPS, ICC, XMP) dropped. Any decoder
 * failure (truncated, malformed, bomb) is a 422 on `file`; the decoder's message is not forwarded.
 */
export async function processImage(input: Uint8Array): Promise<ProcessedImage> {
  const type = detectSourceType(input);
  if (!type) throw fileError('unsupported-type', 'Only JPEG, PNG and WebP images are accepted.');

  let meta: Metadata;
  try {
    meta = await open(input).metadata();
  } catch (error) {
    // sharp refuses over-limit input while reading the header, before any pixel is decoded.
    if (error instanceof Error && /pixel limit/i.test(error.message)) throw tooManyPixels();
    throw fileError('invalid-image', 'The image could not be read.');
  }
  // The decoder must agree with the magic bytes (blocks files that sniff as another format).
  if (meta.format !== type || !meta.width || !meta.height) {
    throw fileError('invalid-image', 'The image could not be read.');
  }
  if (meta.width * meta.height > MEDIA_MAX_PIXELS) {
    throw tooManyPixels();
  }
  // EXIF orientation 5-8 swaps the axes.
  const swap = (meta.orientation ?? 1) >= 5;
  const width = swap ? meta.height : meta.width;
  const height = swap ? meta.width : meta.height;
  if (width > MAX_EDGE || height > MAX_EDGE) {
    throw fileError('too-large-dimensions', 'The image is too large (limit 20000 px per side).');
  }
  if (width < MEDIA_MIN_WIDTH) {
    throw fileError('too-narrow', 'The image must be at least 320 px wide.');
  }

  try {
    const variants: EncodedVariant[] = [];
    for (const plan of planVariants(width)) {
      let pipe = open(input).rotate().resize({ width: plan.width, withoutEnlargement: true });
      if (plan.format === 'avif') pipe = pipe.avif({ quality: 50, effort: 4 });
      else if (plan.format === 'webp') pipe = pipe.webp({ quality: 80 });
      else pipe = pipe.flatten({ background: '#ffffff' }).jpeg({ quality: 82, mozjpeg: true });
      variants.push({ ...plan, data: await pipe.toBuffer() });
    }
    return { mime: MIME[type], width, height, variants };
  } catch {
    throw fileError('invalid-image', 'The image could not be processed.');
  }
}
