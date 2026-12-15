// Media admin contracts (plan docs/architecture/m2-catalog-admin-plan.md section 3.4).
// Framework-free: safe to import from client code.
import { z } from 'zod';
import { zLine } from './catalog-admin-common';

/** Largest accepted image file (schema.md `media_assets_bytes_ck`). */
export const MEDIA_MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Multipart framing allowance on top of the file (alt text fields, boundaries). */
export const MEDIA_MAX_BODY_BYTES = MEDIA_MAX_FILE_BYTES + 64 * 1024;
/** Decoded pixel budget (ADR-020): larger images are refused before decoding. */
export const MEDIA_MAX_PIXELS = 40_000_000;
/** Narrower uploads are refused so every asset has a variant of each format. */
export const MEDIA_MIN_WIDTH = 320;
/** Closed variant width set (ADR-020 clarification 2026-12-09). */
export const MEDIA_VARIANT_WIDTHS = [320, 640, 960, 1440, 2048] as const;
export type MediaVariantWidth = (typeof MEDIA_VARIANT_WIDTHS)[number];
export const MEDIA_VARIANT_FORMATS = ['avif', 'webp', 'jpeg'] as const;
export type MediaVariantFormat = (typeof MEDIA_VARIANT_FORMATS)[number];

const altText = zLine(300);

/** Alt text per locale; `az` is required, `en: null` removes the English text. */
export const mediaAltPatch = z.strictObject({
  az: altText,
  en: altText.nullable().optional(),
});

/** PATCH body: replaces the alt text (last write wins, decision D3). */
export const mediaPatchBody = z.strictObject({ alt: mediaAltPatch });
export type MediaPatchBody = z.infer<typeof mediaPatchBody>;

/** Text fields of the multipart upload (`file` is the other part). */
export const mediaUploadFields = z.strictObject({
  altAz: altText,
  altEn: altText.optional(),
});
export type MediaUploadFields = z.infer<typeof mediaUploadFields>;

export interface MediaVariantDto {
  readonly width: number;
  readonly format: MediaVariantFormat;
  readonly bytes: number | null;
  /** Public path served by Caddy / the dev handler (ADR-009). */
  readonly url: string;
}

export interface MediaDto {
  readonly id: string;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
  /** Size of the uploaded file (the original itself is never stored). */
  readonly bytes: number;
  readonly alt: { readonly az: string; readonly en: string | null };
  readonly variants: readonly MediaVariantDto[];
  readonly createdAt: string;
  readonly updatedAt: string;
}
