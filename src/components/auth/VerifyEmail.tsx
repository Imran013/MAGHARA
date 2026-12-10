'use client';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/components/forms/api';
import { useFragmentToken } from './useFragmentToken';
import { localePath, LOGIN } from './paths';
import styles from './Auth.module.css';

type State = 'checking' | 'verified' | 'invalid' | 'error';

/** Reads the token from the URL fragment, removes it from the address bar, then confirms it by POST. */
export function VerifyEmail() {
  const locale = useLocale();
  const t = useTranslations('auth.verify');
  const fragment = useFragmentToken();
  const [outcome, setOutcome] = useState<Exclude<State, 'checking'> | null>(null);
  const token = fragment?.token ?? null;
  const posted = useRef(false);

  useEffect(() => {
    // Strict Mode runs effects twice: confirm the token only once.
    if (token === null || posted.current) return;
    posted.current = true;
    void api('POST', '/api/v1/auth/verify-email', { token }).then((result) => {
      if (result.ok) setOutcome('verified');
      else setOutcome(result.failure.kind === 'field' ? 'invalid' : 'error');
    });
  }, [token]);

  const state: State =
    fragment === null ? 'checking' : token === null ? 'invalid' : (outcome ?? 'checking');
  return (
    <div className={styles.status} role="status" aria-live="polite">
      <p className={styles.lead}>{t(state)}</p>
      {state === 'verified' ? (
        <Link className={styles.link} href={localePath(locale, LOGIN)}>
          {t('toLogin')}
        </Link>
      ) : null}
    </div>
  );
}
