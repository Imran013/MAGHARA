import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from '@/components/content/Markdown';
import type { MdBlock } from '@/contracts/content';
import az from '@/messages/az.json';
import en from '@/messages/en.json';

const keys = (o: unknown, prefix = ''): string[] =>
  typeof o === 'object' && o !== null
    ? Object.entries(o).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))
    : [prefix];

describe('Markdown renderer', () => {
  it('shows hostile text as text and never emits raw HTML or unsafe links', () => {
    const nodes: MdBlock[] = [
      {
        type: 'paragraph',
        children: [
          { type: 'text', text: '<script>alert(1)</script><img src=x onerror=alert(1)>' },
          { type: 'link', href: 'javascript:alert(1)', children: [{ type: 'text', text: 'bad' }] },
          { type: 'link', href: 'https://example.com/a', children: [{ type: 'text', text: 'ok' }] },
        ],
      },
    ];
    const html = renderToStaticMarkup(<Markdown nodes={nodes} />);
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('href="https://example.com/a"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('never renders an h1 inside a body (the page owns it)', () => {
    const nodes: MdBlock[] = [
      { type: 'heading', level: 1, children: [{ type: 'text', text: 'T' }] },
    ];
    expect(renderToStaticMarkup(<Markdown nodes={nodes} />)).toContain('<h2>');
    expect(renderToStaticMarkup(<Markdown nodes={nodes} />)).not.toContain('<h1');
  });
});

describe('storefront messages', () => {
  it('az and en have the same keys', () => {
    expect(keys(en).sort()).toEqual(keys(az).sort());
  });
});
