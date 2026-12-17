'use client';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import type { AccountProfile } from '@/contracts/account';
import { AddressBook } from '@/components/account/AddressBook';
import { EmailSection } from '@/components/account/EmailSection';
import { PasswordSection } from '@/components/account/PasswordSection';
import { ProfileSection } from '@/components/account/ProfileSection';
import accountStyles from '@/components/account/Account.module.css';
import { api } from '@/components/forms/api';
import { failureMessage } from '@/components/forms/messages';
import { localePath, LOGIN } from './paths';
import styles from './Auth.module.css';

/** Signed-in account page. The session lives in an HttpOnly cookie; `GET /account` is the source of truth. */
export function AccountPanel() {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations('auth.account');
  const tf = useTranslations('forms');
  const [me, setMe] = useState<AccountProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const signedOut = useCallback(() => router.replace(localePath(locale, LOGIN)), [locale, router]);
  const load = useCallback(async () => {
    const result = await api<AccountProfile>('GET', '/api/v1/account');
    if (result.ok) {
      setMe(result.data);
      setError(null);
    } else if (result.failure.kind === 'unauthenticated') signedOut();
    else setError(failureMessage(result.failure, tf));
  }, [signedOut, tf]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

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

  if (me === null) {
    return error === null ? (
      <p aria-busy="true">{t('loading')}</p>
    ) : (
      <div className={accountStyles.stack}>
        <p role="alert">{error}</p>
        <button type="button" className={accountStyles.secondary} onClick={() => void load()}>
          {t('retry')}
        </button>
      </div>
    );
  }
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
      {error === null ? null : <p role="alert">{error}</p>}
      <button type="button" className={styles.link} disabled={busy} onClick={logout}>
        {t('logout')}
      </button>
      <ProfileSection profile={me} onSaved={setMe} onSignedOut={signedOut} />
      <EmailSection onSignedOut={signedOut} />
      <PasswordSection onSignedOut={signedOut} />
      <AddressBook onSignedOut={signedOut} />
    </div>
  );
}
