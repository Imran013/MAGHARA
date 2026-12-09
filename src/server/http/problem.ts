import 'server-only';
import type { ZodError } from 'zod';
import { PROBLEM_TYPES, type FieldError, type ProblemSlug } from '../shared';

export interface ProblemDocument {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  requestId: string;
  errors?: readonly FieldError[];
}

export interface ProblemInput {
  /** Trusted `APP_ORIGIN`, or `null` when configuration itself failed (type becomes `about:blank`). */
  origin: string | null;
  slug: ProblemSlug;
  detail?: string | undefined;
  instance?: string | undefined;
  requestId: string;
  errors?: readonly FieldError[] | undefined;
  /** `Retry-After` seconds (429/503); `service-unavailable` defaults to 5. */
  retryAfterSeconds?: number | undefined;
}

/**
 * RFC 9457 problem response. `internal` carries only type, title, status and requestId (SEC-13):
 * no detail or instance, so nothing derived from the failure can reach the client.
 */
export function problemResponse(input: ProblemInput): Response {
  const def = PROBLEM_TYPES[input.slug];
  const bare = input.slug === 'internal';
  const body: ProblemDocument = {
    type:
      input.origin === null
        ? 'about:blank'
        : `${input.origin.replace(/\/+$/, '')}/problems/${input.slug}`,
    title: def.title,
    status: def.status,
    ...(!bare && input.detail !== undefined ? { detail: input.detail } : {}),
    ...(!bare && input.instance !== undefined ? { instance: input.instance } : {}),
    requestId: input.requestId,
    ...(!bare && input.errors && input.errors.length > 0 ? { errors: input.errors } : {}),
  };
  return new Response(JSON.stringify(body), {
    status: def.status,
    headers: {
      'content-type': 'application/problem+json; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-request-id': input.requestId,
      ...(input.retryAfterSeconds !== undefined
        ? { 'retry-after': String(Math.max(1, Math.ceil(input.retryAfterSeconds))) }
        : input.slug === 'service-unavailable'
          ? { 'retry-after': '5' }
          : {}),
    },
  });
}

/** Single place where Zod errors become RFC 9457 field errors. Never echoes submitted values. */
export function zodToFieldErrors(error: ZodError, prefix = ''): FieldError[] {
  return error.issues.map((issue) => ({
    pointer:
      `${prefix}${issue.path.map((p) => `/${String(p).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('')}` ||
      '/',
    code: issue.code,
    message: MESSAGES[issue.code] ?? 'Dəyər düzgün deyil.',
  }));
}

// Azerbaijani message catalogue (raw Zod English text is never shown to users).
const MESSAGES: Record<string, string> = {
  invalid_type: 'Dəyər gözlənilən tipdə deyil.',
  too_small: 'Dəyər çox qısadır və ya kiçikdir.',
  too_big: 'Dəyər çox uzundur və ya böyükdür.',
  invalid_format: 'Format düzgün deyil.',
  unrecognized_keys: 'Naməlum sahə göndərilib.',
  invalid_value: 'Qəbul edilməyən dəyər.',
  custom: 'Dəyər düzgün deyil.',
};
