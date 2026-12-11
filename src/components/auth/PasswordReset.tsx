'use client';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { passwordResetConfirmBody, passwordResetRequestBody } from '@/contracts/customer-auth';
import { api } from '@/components/forms/api';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import { useFragmentToken } from './useFragmentToken';
import { FIELD_PARAMS, localePath, LOGIN } from './paths';
import styles from './Auth.module.css';

type Mode = 'request' | 'requested' | 'confirm' | 'done' | 'invalid-token';

/** Request form, or (with `#t=` in the URL) the set-new-password form. The token stays in memory only. */
export function PasswordReset() {
  const fragment = useFragmentToken();
  // Set by the user's progress (sent / done / new link); otherwise derived from the URL read.
  const [override, setOverride] = useState<Mode | null>(null);
  if (fragment === null) return <div aria-busy="true" />;
  // A fragment that is not a valid token is a broken link, not a request for a new one.
  const mode: Mode =
    override ??
    (fragment.token !== null ? 'confirm' : fragment.hadFragment ? 'invalid-token' : 'request');
  if (mode === 'request' || mode === 'requested') {
    return <RequestForm sent={mode === 'requested'} onSent={() => setOverride('requested')} />;
  }
  return (
    <ConfirmForm
      mode={mode}
      token={fragment.token}
      onDone={() => setOverride('done')}
      onInvalid={() => setOverride('invalid-token')}
      onRequestNew={() => setOverride('request')}
    />
  );
}

function RequestForm({ sent, onSent }: { sent: boolean; onSent: () => void }) {
  const locale = useLocale();
  const t = useTranslations('auth.reset');
  const tf = useTranslations('forms');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const errors = useFormErrors(tf);

  async function submit() {
    errors.clear();
    const checked = validateWith(passwordResetRequestBody, {
      email,
      locale: locale === 'en' ? 'en' : 'az',
    });
    if (!checked.ok) {
      errors.fail(checked.errors);
      return;
    }
    setBusy(true);
    const result = await api('POST', '/api/v1/auth/password-reset', checked.data);
    setBusy(false);
    // Always the same confirmation, whether or not the address is registered (SEC-29).
    if (result.ok) onSent();
    else errors.failWith(result.failure, { fieldKey: fieldMessageKey });
  }

  if (sent) {
    return (
      <div className={styles.status} role="status">
        <p className={styles.lead}>{t('sent')}</p>
        <Link className={styles.inline} href={localePath(locale, LOGIN)}>
          {t('backToLogin')}
        </Link>
      </div>
    );
  }
  const message = errors.fields['email'] ? tf(errors.fields['email']) : undefined;
  return (
    <>
      <p className={styles.lead}>{t('lead')}</p>
      <Form
        summaryTitle={tf('summaryTitle')}
        items={message ? [{ id: 'email', message }] : []}
        formMessage={errors.form}
        attempt={errors.attempt}
        busy={busy}
        submitLabel={t('send')}
        busyLabel={tf('busy')}
        onSubmit={submit}
      >
        <TextField
          id="email"
          label={t('email')}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          error={message}
        />
      </Form>
      <div className={styles.links}>
        <Link className="mg-link-nav" href={localePath(locale, LOGIN)}>{t('backToLogin')}</Link>
      </div>
    </>
  );
}

function ConfirmForm({
  mode,
  token,
  onDone,
  onInvalid,
  onRequestNew,
}: {
  mode: Mode;
  token: string | null;
  onDone: () => void;
  onInvalid: () => void;
  onRequestNew: () => void;
}) {
  const locale = useLocale();
  const t = useTranslations('auth.reset');
  const tf = useTranslations('forms');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const errors = useFormErrors(tf);

  async function submit() {
    errors.clear();
    const checked = validateWith(passwordResetConfirmBody, {
      token: token ?? '',
      newPassword: password,
    });
    if (!checked.ok) {
      const { newPassword } = checked.errors;
      errors.fail(newPassword ? { newPassword } : {});
      return;
    }
    if (password !== again) {
      errors.fail({ confirm: 'mismatch' });
      return;
    }
    setBusy(true);
    const result = await api('POST', '/api/v1/auth/password-reset/confirm', checked.data);
    if (result.ok) {
      onDone();
      return;
    }
    setBusy(false);
    if (result.failure.kind === 'field' && 'token' in result.failure.fields) onInvalid();
    else errors.failWith(result.failure, { fieldKey: fieldMessageKey });
  }

  if (mode === 'done') {
    return (
      <div className={styles.status} role="status">
        <p className={styles.lead}>{t('done')}</p>
        <Link className={styles.link} href={localePath(locale, LOGIN)}>
          {t('toLogin')}
        </Link>
      </div>
    );
  }
  if (mode === 'invalid-token') {
    return (
      <div className={styles.status} role="alert">
        <p className={styles.lead}>{t('invalidToken')}</p>
        <button type="button" className={styles.link} onClick={onRequestNew}>
          {t('newLink')}
        </button>
      </div>
    );
  }
  const text = (field: string) =>
    errors.fields[field] ? tf(errors.fields[field], FIELD_PARAMS) : undefined;
  const items = [
    { id: 'newPassword', message: text('newPassword') },
    { id: 'confirm', message: text('confirm') },
  ].filter((i): i is { id: string; message: string } => i.message !== undefined);
  const toggleLabels = { show: tf('showPassword'), hide: tf('hidePassword') };
  return (
    <Form
      summaryTitle={tf('summaryTitle')}
      items={items}
      formMessage={errors.form}
      attempt={errors.attempt}
      busy={busy}
      submitLabel={t('submitConfirm')}
      busyLabel={tf('busy')}
      onSubmit={submit}
    >
      <TextField
        id="newPassword"
        label={t('newPassword')}
        type="password"
        autoComplete="new-password"
        hint={t('passwordHint', FIELD_PARAMS)}
        value={password}
        onChange={setPassword}
        error={text('newPassword')}
        toggleLabels={toggleLabels}
      />
      <TextField
        id="confirm"
        label={t('confirmPassword')}
        type="password"
        autoComplete="new-password"
        value={again}
        onChange={setAgain}
        error={text('confirm')}
        toggleLabels={toggleLabels}
      />
    </Form>
  );
}
