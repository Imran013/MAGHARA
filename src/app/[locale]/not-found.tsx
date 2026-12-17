import { useLocale, useTranslations } from 'next-intl';
import { ErrorView } from '@/components/content/ErrorView';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { switcherTargets } from '@/i18n/alternates';
import { Link } from '@/i18n/navigation';

export default function LocaleNotFound() {
  const t = useTranslations('notFound');
  const locale = useLocale();
  return (
    <StorefrontShell locale={locale} targets={switcherTargets('/')} prefetch={false}>
      <ErrorView code="404" title={t('title')} text={t('text')}>
        <Link href="/" prefetch={false}>
          {t('home')}
        </Link>
      </ErrorView>
    </StorefrontShell>
  );
}
