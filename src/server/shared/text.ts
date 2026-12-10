import 'server-only';
import type { Locale } from '@/contracts/locales';
const FOLD: Readonly<Record<string, string>> = {
  ə: 'e',
  ş: 's',
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  ö: 'o',
  ü: 'u',
};

/** Azerbaijani-aware lowercase: İ -> i, I -> ı (never locale-dependent `toLowerCase`). */
export function lowerAz(text: string): string {
  return text.normalize('NFC').replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
}

/**
 * ADR-013: NFC -> az lowercase -> fold ə ş ç ğ ı ö ü -> strip other diacritics ->
 * non-alphanumerics collapse to single spaces. Idempotent.
 */
export function normalizeAz(text: string): string {
  const lowered = lowerAz(text)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .normalize('NFC');
  let folded = '';
  for (const ch of lowered) folded += FOLD[ch] ?? ch;
  return folded.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/**
 * ADR-022 §1.6: NFKC -> default lowercase -> strip combining marks -> fold ə -> e, ı -> i ->
 * non-alphanumerics collapse to single spaces. Idempotent. Azerbaijani words typed on the English
 * site fold like `normalizeAz` for the letters ə and ı (other az letters keep their base letter).
 */
export function normalizeEn(text: string): string {
  const lowered = text
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .normalize('NFKC');
  const folded = lowered.replace(/ə/g, 'e').replace(/ı/g, 'i');
  return folded.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Locale dispatcher for search documents and queries (ADR-022 §1.6). */
export function normalizeSearchText(text: string, locale: Locale): string {
  return locale === 'en' ? normalizeEn(text) : normalizeAz(text);
}

const SLUG_MAX = 80;

export interface SlugOptions {
  /** Used (itself slugified) when `text` has no ASCII letters or digits, e.g. `"???"`. */
  fallback?: string;
}

/**
 * ASCII `[a-z0-9-]`, max 80 chars, no leading/trailing/double hyphen.
 *
 * Returns `''` when the input has no letters or digits (e.g. `"???"` or `""`). Callers that need
 * a non-empty slug MUST handle that: pass `{ fallback }` or check the result. A slug is never
 * made unique here; uniqueness is the owning module's job.
 */
export function slugifyAz(text: string, options: SlugOptions = {}): string {
  const slug = slugifyOnce(text);
  if (slug !== '' || options.fallback === undefined) return slug;
  return slugifyOnce(options.fallback);
}

function slugifyOnce(text: string): string {
  const ascii = normalizeAz(text)
    .replace(/[^a-z0-9 ]+/g, ' ')
    .trim();
  return ascii.replace(/ +/g, '-').slice(0, SLUG_MAX).replace(/-+$/, '');
}

// C0 (U+0000-001F), DEL, C1 (U+0080-009F), bidi embeddings/overrides (U+202A-202E), isolates
// (U+2066-2069) and the invisible direction marks ALM U+061C, LRM U+200E, RLM U+200F. SEC-16.
// Single-line text additionally loses zero-width characters (U+200B-U+200D, U+FEFF), which make
// visually identical but different names/titles.
const CONTROL_AND_BIDI =
  /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const CONTROL_AND_BIDI_KEEP_NEWLINE =
  /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * Free-text input hygiene (SEC-16): NFC, then drop C0/C1 control characters and bidi overrides.
 * `multiline` keeps `\n` (a lone `\r` and `\r\n` become `\n`). Does not trim: callers decide.
 */
export function sanitizeText(text: string, options: { multiline?: boolean } = {}): string {
  const nfc = text.normalize('NFC');
  if (options.multiline) {
    return nfc.replace(/\r\n?/g, '\n').replace(CONTROL_AND_BIDI_KEEP_NEWLINE, '');
  }
  return nfc.replace(CONTROL_AND_BIDI, '');
}

/** Escapes `\`, `%` and `_` so user text is matched literally inside a LIKE/ILIKE pattern. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, '\\$&');
}
