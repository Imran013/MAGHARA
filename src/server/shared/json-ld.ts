import 'server-only';

const ESCAPES: Readonly<Record<string, string>> = {
  '<': '\\u003c',
  '>': '\\u003e',
  '&': '\\u0026',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

/**
 * Serialises structured data for a `<script type="application/ld+json">` element (SEC-19).
 * `<`, `>`, `&`, U+2028 and U+2029 become `\uXXXX`, so the text can never close the script
 * element or start an HTML comment, and `JSON.parse` still returns the same value.
 */
export function serializeJsonLd(data: unknown): string {
  const text = JSON.stringify(data);
  if (text === undefined) throw new TypeError('JSON-LD data must be JSON-serialisable');
  return text.replace(/[<>&\u2028\u2029]/g, (ch) => ESCAPES[ch] ?? ch);
}

/**
 * Props for a JSON-LD script element: `<script {...jsonLdScript(data)} />`.
 * One of the two places allowed to use `dangerouslySetInnerHTML` (the other is `renderMarkdown`).
 */
export function jsonLdScript(data: unknown): {
  type: 'application/ld+json';
  dangerouslySetInnerHTML: { __html: string };
} {
  return {
    type: 'application/ld+json',
    dangerouslySetInnerHTML: { __html: serializeJsonLd(data) },
  };
}
