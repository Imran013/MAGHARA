import { defineRouting } from 'next-intl/routing';
import { DEFAULT_LOCALE, LOCALES } from '@/contracts/locales';

/**
 * ADR-022 §1.1: az unprefixed, en under /en. The URL alone decides the language: no detection from
 * Accept-Language and no locale cookie. English segments follow docs/design/information-architecture.md.
 */
export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: 'as-needed',
  localeDetection: false,
  alternateLinks: false,
  localeCookie: false,
  pathnames: {
    '/': '/',
    '/kataloq': { az: '/kataloq', en: '/catalog' },
    '/hediyye-qutulari': { az: '/hediyye-qutulari', en: '/gift-boxes' },
    '/hediyye-tap': { az: '/hediyye-tap', en: '/find-a-gift' },
    '/oz-qutunu-yarat': { az: '/oz-qutunu-yarat', en: '/build-your-box' },
    '/sebet': { az: '/sebet', en: '/cart' },
    '/sifaris': { az: '/sifaris', en: '/checkout' },
    '/sifaris/tesdiq/[orderNumber]': {
      az: '/sifaris/tesdiq/[orderNumber]',
      en: '/checkout/confirmation/[orderNumber]',
    },
    '/odenis/sandbox/[paymentId]': '/odenis/sandbox/[paymentId]',
    '/haqqimizda': { az: '/haqqimizda', en: '/about' },
    '/elaqe': { az: '/elaqe', en: '/contact' },
    '/catdirilma': { az: '/catdirilma', en: '/delivery' },
    '/qaytarma-ve-deyisme': { az: '/qaytarma-ve-deyisme', en: '/returns-and-exchanges' },
    '/mexfilik-siyaseti': { az: '/mexfilik-siyaseti', en: '/privacy-policy' },
    '/istifade-sertleri': { az: '/istifade-sertleri', en: '/terms-of-use' },
  },
});

/** Pages with a fixed path; dynamic ones need params and are built where they are linked. */
export type AppPathname = Exclude<keyof typeof routing.pathnames, `${string}[${string}`>;
