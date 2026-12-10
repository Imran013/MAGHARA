'use client';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { CustomerMe } from '@/contracts/customer-auth';
import { api } from '@/components/forms/api';
import { failureMessage } from '@/components/forms/messages';
import { localePath, LOGIN } from './paths';
import styles from './Auth.module.css';

/** Minimal signed-in landing. The session lives in an HttpOnly cookie; `/auth/me` is the only source of truth. */
export function AccountPanel() {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations('auth.account');
  const tf = useTranslations('forms');
  const [me, setMe] = useState<CustomerMe | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void api<CustomerMe>('GET', '/api/v1/auth/me').then((result) => {
      if (result.ok) setMe(result.data);
      else if (result.failure.kind === 'unauthenticated') router.replace(localePath(locale, LOGIN));
      else setError(failureMessage(result.failure, tf));
    });
  }, [locale, router, tf]);

  async function logout() {
    setBusy(true);
    const result = await api('POST', '/api/v1/auth/logout');
    if (result.ok) {
      router.replace(localePath(locale, LOGIN));
      router.refresh();
      return;
    }
    setBusy(false);
    setError(failureMessage(result.failure, tf));
  }

  if (error !== null) return <p role="alert">{error}</p>;
  if (me === null) return <div aria-busy="true" />;
  return (
    <div className={styles.status}>
      <p className={styles.lead}>{t('hello', { name: me.fullName })}</p>
      <dl className={styles.facts}>
        <div>
          <dt>{t('email')}</dt>
          <dd>{me.email}</dd>
        </div>
      </dl>
      {me.emailVerified ? null : <p className={styles.notice}>{t('notVerified')}</p>}
      <button type="button" className={styles.link} disabled={busy} onClick={logout}>
        {t('logout')}
      </button>
    </div>
  );
}
