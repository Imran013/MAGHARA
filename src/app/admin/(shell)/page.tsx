import { getTranslations } from 'next-intl/server';
import Link from 'next/link';
import { hasPermission } from '@/components/admin/access';
import styles from '@/components/admin/Admin.module.css';
import { ADMIN_SECTIONS } from '@/components/admin/sections';
import { staffPrincipal } from './staff-gate';

export const dynamic = 'force-dynamic';

/**
 * Admin home: the signed-in name and role, and shortcuts to the sections the staff member may open.
 * No metrics: none of the figures are computed yet, so none are shown.
 */
export default async function AdminHome() {
  const t = await getTranslations('admin');
  const me = await staffPrincipal();
  const sections = ADMIN_SECTIONS.filter((section) =>
    hasPermission([...me.permissions], section.permission),
  );

  return (
    <section className={styles.page} aria-labelledby="home-title">
      <div className={styles.header}>
        <h1 id="home-title" className={styles.title}>
          {t('title')}
        </h1>
      </div>
      <dl className={styles.defs}>
        <dt>{t('dashboard.name')}</dt>
        <dd>{me.fullName}</dd>
        <dt>{t('dashboard.role')}</dt>
        <dd>{me.roleName}</dd>
      </dl>
      {sections.length === 0 ? (
        <p className={styles.notice}>{t('dashboard.noSections')}</p>
      ) : (
        <section aria-labelledby="home-shortcuts">
          <h2 id="home-shortcuts" className={styles.sectionTitle}>
            {t('dashboard.shortcuts')}
          </h2>
          <ul className={styles.cards}>
            {sections.map((section) => (
              <li key={section.href}>
                <Link href={section.href} className={styles.card}>
                  <span>{t(section.label)}</span>
                  <span className={styles.cardHint}>{t(`dashboard.cards.${section.hint}`)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
