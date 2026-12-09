import { useLocale, useTranslations } from 'next-intl';
import { StorefrontShell } from '@/components/layout/StorefrontShell';
import { switcherTargets } from '@/i18n/alternates';
import { Link } from '@/i18n/navigation';
import styles from '@/components/layout/NotFound.module.css';

export default function LocaleNotFound() {
  const t = useTranslations('notFound');
  const locale = useLocale();
  return (
    <StorefrontShell locale={locale} targets={switcherTargets('/')} prefetch={false}>
      <div className={styles.page}>
        <h1>{t('title')}</h1>
        <p>{t('text')}</p>
        <Link className={styles.link} href="/">
          {t('home')}
        </Link>
      </div>
    </StorefrontShell>
  );
}
