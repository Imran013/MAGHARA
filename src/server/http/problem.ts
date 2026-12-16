import 'server-only';
import type { ZodError } from 'zod';
import { PROBLEM_TYPES, type FieldError, type ProblemSlug } from '../shared';

/**
 * Problem types of one feature that carry their own status (api-contracts.md section 1) and, for
 * `cart-changed` and `out-of-stock`, extension members such as the updated cart.
 */
export const DOMAIN_PROBLEMS = {
  'cart-changed': { status: 409, title: 'The cart changed' },
  'out-of-stock': { status: 409, title: 'Out of stock' },
  'age-attestation-required': { status: 422, title: 'Age attestation required' },
} as const;

export class DomainProblem extends Error {
  constructor(
    readonly slug: keyof typeof DOMAIN_PROBLEMS,
    detail: string,
    /** Extra top-level members of the problem document. Server-built, client-safe data only. */
    readonly extensions: Readonly<Record<string, unknown>> = {},
  ) {
    super(detail);
    this.name = 'DomainProblem';
  }
}

export function domainProblemResponse(
  error: DomainProblem,
  input: { origin: string; instance: string; requestId: string },
): Response {
  const def = DOMAIN_PROBLEMS[error.slug];
  const body = {
    ...error.extensions,
    type: `${input.origin.replace(/\/+$/, '')}/problems/${error.slug}`,
    title: def.title,
    status: def.status,
    detail: error.message,
    instance: input.instance,
    requestId: input.requestId,
  };
  return new Response(JSON.stringify(body), {
    status: def.status,
    headers: {
      'content-type': 'application/problem+json; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-request-id': input.requestId,
    },
  });
}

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
