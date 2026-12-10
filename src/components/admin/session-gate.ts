/** Errors that mean "no usable staff session": the only ones that send the user to sign-in. */
const SIGNED_OUT_SLUGS: ReadonlySet<unknown> = new Set(['unauthenticated', 'two-factor-required']);

/** Structural check (no server import) so the rule is unit-testable. Anything else must rethrow. */
export function isSignedOutError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'slug' in error &&
    SIGNED_OUT_SLUGS.has((error as { slug: unknown }).slug)
  );
}
