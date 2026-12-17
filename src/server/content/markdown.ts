import 'server-only';
import { isSafeHref, type MdBlock, type MdInline } from '@/contracts/content';

/**
 * Markdown -> AST, a deliberately small subset: paragraphs, headings, lists, blockquotes, fenced
 * code, rules, and inline strong / emphasis / code / links. The output is data, never HTML: raw
 * HTML in the source is kept as literal text, images are reduced to their alt text, and a link
 * survives only if its target is an `https:` URL, `mailto:`, `tel:` or a site-relative path.
 * The renderer on the storefront must treat `text` as text (React escapes it).
 */

const MAX_DEPTH = 3;
/** A closing delimiter further away than this is treated as absent (bounds the scan, no ReDoS). */
const WINDOW = 2000;

function safeLink(href: string): boolean {
  return isSafeHref(href) || /^(mailto:|tel:)[^\s\\]{1,200}$/i.test(href);
}

function pushText(out: MdInline[], text: string): void {
  if (text === '') return;
  const last = out[out.length - 1];
  if (last?.type === 'text') last.text += text;
  else out.push({ type: 'text', text });
}

function closer(src: string, from: number, token: string): number {
  const idx = src.slice(from, from + WINDOW).indexOf(token);
  return idx < 0 ? -1 : from + idx;
}

export function parseInline(src: string, depth = 0): MdInline[] {
  const out: MdInline[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i] as string;
    if (ch === '\\' && i + 1 < src.length && /[\\`*_[\]()!#<>&]/.test(src[i + 1] as string)) {
      pushText(out, src[i + 1] as string);
      i += 2;
      continue;
    }
    if (ch === '`') {
      const end = closer(src, i + 1, '`');
      if (end > i + 1) {
        out.push({ type: 'code', text: src.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (depth < MAX_DEPTH && (src.startsWith('**', i) || src.startsWith('__', i))) {
      const token = src.slice(i, i + 2);
      const end = closer(src, i + 2, token);
      if (end > i + 2) {
        out.push({ type: 'strong', children: parseInline(src.slice(i + 2, end), depth + 1) });
        i = end + 2;
        continue;
      }
    }
    if (depth < MAX_DEPTH && (ch === '*' || ch === '_')) {
      const end = closer(src, i + 1, ch);
      if (end > i + 1) {
        out.push({ type: 'em', children: parseInline(src.slice(i + 1, end), depth + 1) });
        i = end + 1;
        continue;
      }
    }
    if (ch === '[' || (ch === '!' && src[i + 1] === '[')) {
      const image = ch === '!';
      const open = image ? i + 1 : i;
      const mid = closer(src, open + 1, '](');
      const end = mid < 0 ? -1 : closer(src, mid + 2, ')');
      if (mid > open && end > mid) {
        const label = src.slice(open + 1, mid);
        const href = src.slice(mid + 2, end).trim();
        if (image) {
          pushText(out, label);
        } else if (depth < MAX_DEPTH && safeLink(href)) {
          out.push({ type: 'link', href, children: parseInline(label, depth + 1) });
        } else {
          // Unsafe or unknown target: keep the label, drop the link.
          for (const node of parseInline(label, depth + 1)) out.push(node);
        }
        i = end + 1;
        continue;
      }
    }
    pushText(out, ch);
    i += 1;
  }
  return out;
}

/** Inline content of consecutive lines; a line ending in two spaces becomes a break. */
function inlineLines(lines: string[]): MdInline[] {
  const out: MdInline[] = [];
  lines.forEach((line, idx) => {
    for (const node of parseInline(line.trimEnd())) out.push(node);
    if (idx < lines.length - 1) {
      if (line.endsWith('  ')) out.push({ type: 'break' });
      else pushText(out, ' ');
    }
  });
  return out;
}

export function renderMarkdown(source: string, depth = 0): MdBlock[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;
  const blank = (l: string) => l.trim() === '';
  while (i < lines.length) {
    const line = lines[i] as string;
    if (blank(line)) {
      i += 1;
      continue;
    }
    if (/^ {0,3}```/.test(line)) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !/^ {0,3}```/.test(lines[i] as string)) {
        body.push(lines[i] as string);
        i += 1;
      }
      i += 1;
      blocks.push({ type: 'code', text: body.join('\n') });
      continue;
    }
    const heading = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t#]*$/.exec(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: (heading[1] as string).length as 1 | 2 | 3 | 4 | 5 | 6,
        children: parseInline(heading[2] as string),
      });
      i += 1;
      continue;
    }
    if (/^ {0,3}([-*_])( ?\1){2,}\s*$/.test(line)) {
      blocks.push({ type: 'rule' });
      i += 1;
      continue;
    }
    if (/^ {0,3}>/.test(line) && depth < MAX_DEPTH) {
      const body: string[] = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i] as string)) {
        body.push((lines[i] as string).replace(/^ {0,3}> ?/, ''));
        i += 1;
      }
      blocks.push({ type: 'blockquote', children: renderMarkdown(body.join('\n'), depth + 1) });
      continue;
    }
    const bullet = /^ {0,3}([-*+]|\d{1,9}[.)])[ \t]+/.exec(line);
    if (bullet) {
      const ordered = /\d/.test(bullet[1] as string);
      const items: MdInline[][] = [];
      while (i < lines.length) {
        const m = /^ {0,3}([-*+]|\d{1,9}[.)])[ \t]+(.*)$/.exec(lines[i] as string);
        if (!m || /\d/.test(m[1] as string) !== ordered) break;
        items.push(parseInline(m[2] as string));
        i += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length) {
      const l = lines[i] as string;
      if (
        blank(l) ||
        /^ {0,3}(#{1,6}[ \t]|```|>)/.test(l) ||
        /^ {0,3}([-*+]|\d{1,9}[.)])[ \t]+/.test(l)
      ) {
        break;
      }
      para.push(l.trim() === '' ? l : l.replace(/^ +/, ''));
      i += 1;
    }
    if (para.length === 0) {
      // A line that starts a construct we did not consume: treat it as text to guarantee progress.
      para.push(line);
      i += 1;
    }
    blocks.push({ type: 'paragraph', children: inlineLines(para) });
  }
  return blocks;
}
