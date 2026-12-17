import { describe, expect, it } from 'vitest';
import type { MdBlock, MdInline } from '@/contracts/content';
import { isSafeHref } from '@/contracts/content';
import { renderMarkdown } from '@/server/content/markdown';

/** Every node of an AST, depth first. */
function walk(blocks: readonly (MdBlock | MdInline)[], visit: (n: MdBlock | MdInline) => void) {
  for (const n of blocks) {
    visit(n);
    if ('children' in n) walk(n.children, visit);
    if (n.type === 'list') for (const item of n.items) walk(item, visit);
  }
}
const links = (md: string) => {
  const out: string[] = [];
  walk(renderMarkdown(md), (n) => {
    if (n.type === 'link') out.push(n.href);
  });
  return out;
};

describe('renderMarkdown', () => {
  it('renders the supported subset as an AST', () => {
    const ast = renderMarkdown(
      '# Title\n\nHello **bold** and *em* `code`.\n\n- a\n- b\n\n1. x\n\n> quote\n\n---',
    );
    expect(ast.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'blockquote',
      'rule',
    ]);
    expect(ast[0]).toMatchObject({ type: 'heading', level: 1 });
    expect(ast[2]).toMatchObject({ type: 'list', ordered: false });
    expect(ast[3]).toMatchObject({ type: 'list', ordered: true });
  });

  it('keeps raw HTML as literal text, never as markup', () => {
    const ast = renderMarkdown(
      '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n<b>hi</b>',
    );
    const types = new Set<string>();
    walk(ast, (n) => types.add(n.type));
    expect([...types].sort()).toEqual(['paragraph', 'text']);
    const text = JSON.stringify(ast);
    expect(text).toContain('<script>');
  });

  it('drops dangerous link targets but keeps the label', () => {
    const hostile = [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      ' javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      '//evil.example/x',
      'http://plain.example',
      'ftp://x.example',
      'java\tscript:alert(1)',
      '/\\evil.example',
    ];
    for (const href of hostile) {
      expect(links(`[click](${href})`), href).toEqual([]);
    }
    const labelOnly = renderMarkdown('[click me](javascript:alert(1))');
    expect(JSON.stringify(labelOnly)).toContain('click me');
  });

  it('keeps safe links', () => {
    expect(
      links(
        '[a](https://shop.example/x) [b](/pages/about) [c](mailto:a@b.example) [d](tel:+994500000000)',
      ),
    ).toEqual([
      'https://shop.example/x',
      '/pages/about',
      'mailto:a@b.example',
      'tel:+994500000000',
    ]);
  });

  it('reduces images to alt text (no image nodes)', () => {
    const ast = renderMarkdown('![alt text](https://x.example/a.png)');
    const types = new Set<string>();
    walk(ast, (n) => types.add(n.type));
    expect(types.has('link')).toBe(false);
    expect(JSON.stringify(ast)).toContain('alt text');
  });

  it('terminates quickly on pathological input', () => {
    const started = Date.now();
    renderMarkdown('*'.repeat(100_000));
    renderMarkdown('['.repeat(50_000) + '](' + 'x'.repeat(50_000));
    renderMarkdown('> '.repeat(5000) + 'deep');
    renderMarkdown('**a '.repeat(20_000));
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('isSafeHref allows only https and single-slash relative paths', () => {
    expect(isSafeHref('https://a.example/x')).toBe(true);
    expect(isSafeHref('/a/b?c=1')).toBe(true);
    for (const bad of [
      'javascript:x',
      'http://a.example',
      '//a.example',
      'a/b',
      '',
      '/a b',
      'data:x',
    ]) {
      expect(isSafeHref(bad), bad).toBe(false);
    }
  });
});
