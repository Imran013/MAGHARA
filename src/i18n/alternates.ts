import 'server-only';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@/contracts/locales';
import { getConfig } from '@/server/config';
import { getPathname } from './navigation';
import type { AppPathname } from './routing';

/** Absolute URL of a fixed page in a locale; the origin is APP_ORIGIN, never the request host. */
export function localizedUrl(pathname: AppPathname, locale: Locale): string {
  const path = getPathname({ href: pathname, locale });
  return new URL(path, getConfig().APP_ORIGIN).toString();
}

/** canonical + hreflang (az, en, x-default -> az) for a page that exists in both locales. */
export function alternatesFor(pathname: AppPathname, locale: Locale) {
  const languages: Record<string, string> = {};
  for (const l of LOCALES) languages[l] = localizedUrl(pathname, l);
  languages['x-default'] = localizedUrl(pathname, DEFAULT_LOCALE);
  return { canonical: localizedUrl(pathname, locale), languages };
}

/** Relative hrefs of the other locale's version, for the language switcher. */
export function switcherTargets(pathname: AppPathname): Record<Locale, string> {
  return Object.fromEntries(
    LOCALES.map((l) => [l, getPathname({ href: pathname, locale: l })]),
  ) as Record<Locale, string>;
}
