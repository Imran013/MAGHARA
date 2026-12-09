import { describe, expect, it } from 'vitest';
import { GET } from '@/app/api/health/live/route';

describe('GET /api/health/live', () => {
  it('returns 200 without any config or database and echoes the request id', async () => {
    const res = GET(
      new Request('https://magara.example/api/health/live', {
        headers: { 'x-request-id': 'probe-12345' },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('x-request-id')).toBe('probe-12345');
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});
