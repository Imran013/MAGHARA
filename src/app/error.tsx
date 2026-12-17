'use client';
import Link from 'next/link';
import { ErrorView } from '@/components/content/ErrorView';
import az from '@/messages/az.json';

/** Root error boundary (outside a locale segment): default-locale fixed copy, no error details. */
export default function RootError({ reset }: { error: Error; reset: () => void }) {
  const t = az.serverError;
  return (
    <main id="main">
      <meta name="robots" content="noindex" />
      <ErrorView code="500" title={t.title} text={t.text}>
        <button type="button" onClick={reset}>
          {t.retry}
        </button>
        <Link href="/">{t.home}</Link>
      </ErrorView>
    </main>
  );
}
