import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ErrorView } from '@/components/content/ErrorView';
import RootError from '@/app/error';

describe('error pages', () => {
  it('500 boundary shows fixed copy only, never the error message or stack', () => {
    const err = new Error('SECRET db password=hunter2');
    const html = renderToStaticMarkup(<RootError error={err} reset={() => {}} />);
    expect(html).not.toContain('hunter2');
    expect(html).not.toContain('SECRET');
    expect(html).toContain('500');
    expect(html).toContain('noindex');
  });
  it('ErrorView renders one h1', () => {
    const html = renderToStaticMarkup(
      <ErrorView code="404" title="T" text="x">
        <a href="/">h</a>
      </ErrorView>,
    );
    expect(html.match(/<h1/g)).toHaveLength(1);
  });
});
