import { useTranslations } from 'next-intl';
import styles from './Admin.module.css';

/** 403 content shown inside the shell when the staff member lacks the permission for a page. */
export function Forbidden() {
  const t = useTranslations('admin.shell');
  return (
    <section className={styles.page} aria-labelledby="forbidden-heading">
      <div className={styles.header}>
        <h1 id="forbidden-heading" className={styles.title}>
          {t('forbiddenTitle')}
        </h1>
      </div>
      <p>{t('forbidden')}</p>
    </section>
  );
}
