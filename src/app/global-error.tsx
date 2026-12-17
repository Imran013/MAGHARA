'use client';
import Link from 'next/link';
import { ErrorView } from '@/components/content/ErrorView';
import { RootDocument } from '@/components/layout/RootDocument';
import { DEFAULT_LOCALE } from '@/contracts/locales';
import az from '@/messages/az.json';

/** Last resort when the root layout itself fails: own document, default-locale copy, a plain reload link. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  const t = az.serverError;
  return (
    <RootDocument lang={DEFAULT_LOCALE}>
      <main id="main">
        <meta name="robots" content="noindex" />
        <ErrorView code="500" title={t.title} text={t.text}>
          <button type="button" onClick={reset}>
            {t.retry}
          </button>
          <Link href="/">{t.home}</Link>
        </ErrorView>
      </main>
    </RootDocument>
  );
}
