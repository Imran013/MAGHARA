// Shared building blocks for the catalog admin contracts (api-contracts.md section 5.4, plan
// docs/architecture/m2-catalog-admin-plan.md). Framework-free: safe to import from client code.
import { z } from 'zod';

/** Slug rule (schema.md conventions): lowercase words joined by single hyphens, at most 80 chars. */
export const zCatalogSlug = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

/** No control or format (bidi, zero-width) characters. */
const NO_CONTROL = /^[^\p{Cc}\p{Cf}]*$/u;
/** Same, but a line feed is allowed (multi-line descriptions). */
const NO_CONTROL_KEEP_LF = /^(?:[^\p{Cc}\p{Cf}]|\n)*$/u;

/** Single-line text: NFC, trimmed, `min`..`max` code points, no control characters. */
export const zLine = (max: number, min = 1) =>
  z
    .string()
    .max(max * 4)
    .transform((v) => v.normalize('NFC').trim())
    .pipe(
      z
        .string()
        .min(min)
        .refine((v) => [...v].length <= max, { message: 'too_long' })
        .regex(NO_CONTROL),
    );

/** Multi-line text: CRLF becomes LF, trimmed, at most `max` code points. */
export const zMultiline = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((v) => v.normalize('NFC').replace(/\r\n?/g, '\n').trim())
    .pipe(
      z
        .string()
        .refine((v) => [...v].length <= max, { message: 'too_long' })
        .regex(NO_CONTROL_KEEP_LF),
    );

/** Optimistic-concurrency version as sent in a list body (`If-Match` carries it elsewhere). */
export const zVersion = z.int().min(1).max(2_147_483_647);

/** A JSON Merge Patch must change something. */
export const nonEmptyPatch = <T extends object>(v: T): boolean => Object.keys(v).length > 0;

/** Locale-keyed text of a translatable entity as returned by the API. */
export interface TranslationDto {
  readonly name: string;
  readonly slug: string;
  readonly description: string | null;
  readonly seoTitle: string | null;
  readonly seoDescription: string | null;
}

export interface TranslationsDto {
  readonly az: TranslationDto | null;
  readonly en: TranslationDto | null;
}
