import { useTranslations } from 'next-intl';

/** 403 content shown inside the shell when the staff member lacks the permission for a page. */
export function Forbidden() {
  const t = useTranslations('admin.shell');
  return (
    <section aria-labelledby="forbidden-heading">
      <h1 id="forbidden-heading">{t('forbiddenTitle')}</h1>
      <p>{t('forbidden')}</p>
    </section>
  );
}
