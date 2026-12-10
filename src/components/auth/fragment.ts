const TOKEN = /^[A-Za-z0-9_-]{16,128}$/;

/** Reads `#t=<token>` from a location hash; anything malformed is treated as absent. */
export function parseFragmentToken(hash: string): string | null {
  const value = new URLSearchParams(hash.replace(/^#/, '')).get('t');
  return value !== null && TOKEN.test(value) ? value : null;
}

/**
 * Takes the token out of the address bar: read once, then drop the fragment from the URL and the
 * history entry so it cannot be re-read, bookmarked or shared (SEC-30). Never put it in a URL sent
 * to the server: it only ever travels in a POST body.
 */
export function takeFragmentToken(): string | null {
  const token = parseFragmentToken(window.location.hash);
  if (window.location.hash !== '') {
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }
  return token;
}
