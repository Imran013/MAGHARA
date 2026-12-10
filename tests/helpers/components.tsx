import { render, type RenderResult } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import messages from '@/messages/az.json';

/** Renders with the real Azerbaijani messages, the same provider setup the app uses. */
export function renderAz(ui: ReactElement): RenderResult {
  return render(
    <NextIntlClientProvider locale="az" messages={messages} timeZone="Asia/Baku">
      {ui}
    </NextIntlClientProvider>,
  );
}

export interface JsonReply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

/** Minimal Response stand-in: avoids body streams, so fake timers and microtask flushing stay deterministic. */
export function jsonResponse(reply: JsonReply): Response {
  return {
    ok: reply.status >= 200 && reply.status < 300,
    status: reply.status,
    headers: new Headers(reply.headers ?? {}),
    json: async () => reply.body ?? null,
  } as unknown as Response;
}

/** RFC 9457 problem body with the slug that the admin client reads from `type`. */
export function problem(slug: string): JsonReply['body'] {
  return { type: `https://magara.example/problems/${slug}`, title: slug, status: 0 };
}

/** Replaces global fetch. Routes by method and path without query; no real network is ever used. */
export function stubFetch(
  route: (method: string, path: string, body: unknown) => JsonReply,
): ReturnType<typeof vi.fn> {
  const mock = vi.fn(async (input: string, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    const path = input.split('?')[0] ?? input;
    return jsonResponse(route(init?.method ?? 'GET', path, body));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** Lets pending promise chains (adminFetch -> setState) settle inside act(). */
export async function flushPromises(rounds = 10): Promise<void> {
  const { act } = await import('@testing-library/react');
  await act(async () => {
    for (let i = 0; i < rounds; i += 1) await Promise.resolve();
  });
}
