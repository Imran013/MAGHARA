import { afterEach, describe, expect, it, vi } from 'vitest';
import { transitionProduct } from './products-api';

describe('transitionProduct', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('POSTs an empty JSON body so the server does not answer 415', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await transitionProduct('p1', 3, 'publish');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/p1/publish');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{}');
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/json');
  });
});
