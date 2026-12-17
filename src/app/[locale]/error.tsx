'use client';
import { useTranslations } from 'next-intl';
import { ErrorView } from '@/components/content/ErrorView';
import { Link } from '@/i18n/navigation';

/** Segment error boundary: fixed copy, no stack or message. `reset` re-renders the segment. */
export default function LocaleError({ reset }: { error: Error; reset: () => void }) {
  const t = useTranslations('serverError');
  return (
    <main id="main">
      <meta name="robots" content="noindex" />
      <ErrorView code="500" title={t('title')} text={t('text')}>
        <button type="button" onClick={reset}>
          {t('retry')}
        </button>
        <Link href="/">{t('home')}</Link>
      </ErrorView>
    </main>
  );
}
