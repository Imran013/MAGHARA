// Pure helpers for the staff invite, enrolment and password-reset pages. No DOM access except
// `scrubFragment`, which only runs inside an effect.
import type { Failure } from '@/components/forms/api';

export const FRAGMENT_TOKEN_KEY = 't';
const TOKEN_MIN = 16;
const TOKEN_MAX = 128;

/**
 * Reads the one-time token from a `#t=<token>` fragment. Returns null when the fragment is missing
 * or the value is outside the contract bounds. The fragment is never sent to the server.
 */
export function tokenFromFragment(hash: string): string | null {
  if (!hash.startsWith('#')) return null;
  const value = new URLSearchParams(hash.slice(1)).get(FRAGMENT_TOKEN_KEY);
  if (value === null || value.length < TOKEN_MIN || value.length > TOKEN_MAX) return null;
  return value;
}

/** True when the server rejected the token itself (the only failure shown as a neutral link error). */
export function isTokenRejected(failure: Failure): boolean {
  return failure.kind === 'field' && 'token' in failure.fields;
}

/** Replaces the address with the same path and query but no fragment (no history entry). */
export function scrubFragment(): void {
  if (window.location.hash === '') return;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

/** Plain-text file body for the recovery codes download (one code per line). */
export function recoveryCodesText(codes: readonly string[]): string {
  return `${codes.join('\n')}\n`;
}

/** Groups a base32 secret in blocks of four for manual entry. */
export function groupSecret(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(' ') ?? secret;
}
