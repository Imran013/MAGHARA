import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import styles from './EmberPanel.module.css';

/** The one ember surface on the page. The button is ink (bone fill), never the red primary. */
export async function EmberPanel() {
  const t = await getTranslations('home');
  return (
    <section className={styles.panel} data-surface="ember" aria-labelledby="home-panel">
      <div className={styles.inner}>
        <h2 id="home-panel">{t('panelTitle')}</h2>
        <p>{t('panelText')}</p>
        <Link className={styles.button} href="/hediyye-qutulari">
          {t('panelCta')}
        </Link>
      </div>
    </section>
  );
}
