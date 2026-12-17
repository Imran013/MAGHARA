'use client';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/components/forms/api';
import { useFragmentToken } from './useFragmentToken';
import { ACCOUNT, localePath, LOGIN } from './paths';
import styles from './Auth.module.css';

type State = 'checking' | 'changed' | 'invalid' | 'error';

/** Confirms an email change by POST; the token comes from the URL fragment, never from a GET. */
export function ConfirmEmailChange() {
  const locale = useLocale();
  const t = useTranslations('auth.emailChange');
  const fragment = useFragmentToken();
  const [outcome, setOutcome] = useState<Exclude<State, 'checking'> | null>(null);
  const token = fragment?.token ?? null;
  const posted = useRef(false);

  useEffect(() => {
    if (token === null || posted.current) return;
    posted.current = true;
    void api('POST', '/api/v1/auth/email-change/confirm', { token }).then((result) => {
      if (result.ok) setOutcome('changed');
      else setOutcome(result.failure.kind === 'field' ? 'invalid' : 'error');
    });
  }, [token]);

  const state: State =
    fragment === null ? 'checking' : token === null ? 'invalid' : (outcome ?? 'checking');
  return (
    <div className={styles.status} role="status" aria-live="polite">
      <p className={styles.lead}>{t(state)}</p>
      {state === 'changed' ? (
        <Link className={styles.link} href={localePath(locale, LOGIN)}>
          {t('toLogin')}
        </Link>
      ) : state === 'checking' ? null : (
        <Link className={styles.link} href={localePath(locale, ACCOUNT)}>
          {t('toAccount')}
        </Link>
      )}
    </div>
  );
}
