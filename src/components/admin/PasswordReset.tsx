'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import {
  staffPasswordResetConfirmBody,
  staffPasswordResetRequestBody,
} from '@/contracts/staff-admin';
import { api } from '@/components/forms/api';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import styles from './SignIn.module.css';
import { isTokenRejected } from './staff-auth-flow';
import { useFragmentToken } from './useFragmentToken';

/** `/admin/sifre-berpasi`: with a `#t=` link it confirms the reset, without one it requests a link. */
export function PasswordReset() {
  const link = useFragmentToken();
  if (!link.ready) return null;
  return link.token === null ? <RequestForm /> : <ConfirmForm token={link.token} />;
}

function RequestForm() {
  const t = useTranslations('admin.staffAuth');
  const tf = useTranslations('forms');
  const errors = useFormErrors(tf);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const text = (field: string) => (errors.fields[field] ? tf(errors.fields[field]) : undefined);

  async function submit() {
    errors.clear();
    const checked = validateWith(staffPasswordResetRequestBody, { email });
    if (!checked.ok) return errors.fail(checked.errors);
    setBusy(true);
    const result = await api('POST', '/api/v1/admin/auth/password-reset', checked.data);
    setBusy(false);
    // Same answer whether or not the address exists (SEC-29); only transport or rate problems show.
    if (result.ok || result.failure.kind === 'unauthenticated') return setSent(true);
    errors.failWith(result.failure, { fieldKey: fieldMessageKey });
  }

  return (
    <section className={styles.panel} aria-labelledby="reset-heading">
      <h1 id="reset-heading" className={styles.heading}>
        {t('resetHeading')}
      </h1>
      {sent ? (
        <p role="status">{t('resetRequestSent')}</p>
      ) : (
        <Form
          summaryTitle={tf('summaryTitle')}
          items={Object.keys(errors.fields).flatMap((id) => {
            const message = text(id);
            return message === undefined ? [] : [{ id, message }];
          })}
          formMessage={errors.form}
          attempt={errors.attempt}
          busy={busy}
          submitLabel={t('resetRequestSubmit')}
          busyLabel={tf('busy')}
          onSubmit={submit}
        >
          <TextField
            id="email"
            label={t('email')}
            type="email"
            inputMode="email"
            autoComplete="username"
            value={email}
            onChange={setEmail}
            error={text('email')}
          />
        </Form>
      )}
      <p>
        <Link href="/admin/giris">{t('backToSignIn')}</Link>
      </p>
    </section>
  );
}

function ConfirmForm({ token }: { token: string }) {
  const t = useTranslations('admin.staffAuth');
  const tf = useTranslations('forms');
  const errors = useFormErrors(tf);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [factor, setFactor] = useState<'totp' | 'recovery'>('totp');
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [rejected, setRejected] = useState(false);
  const text = (field: string) => (errors.fields[field] ? tf(errors.fields[field]) : undefined);

  async function submit() {
    errors.clear();
    if (password !== confirm) return errors.fail({ confirm: 'mismatch' });
    const factorInput = factor === 'totp' ? { totpCode } : { recoveryCode };
    const checked = validateWith(staffPasswordResetConfirmBody, {
      token,
      newPassword: password,
      ...factorInput,
    });
    if (!checked.ok) return errors.fail(checked.errors);
    setBusy(true);
    const result = await api('POST', '/api/v1/admin/auth/password-reset/confirm', checked.data);
    setBusy(false);
    if (result.ok) return setDone(true);
    if (isTokenRejected(result.failure)) return setRejected(true);
    errors.failWith(result.failure, {
      fieldKey: fieldMessageKey,
      unauthenticated: t('resetConfirmFailed'),
    });
  }

  if (done) {
    return (
      <section className={styles.panel} aria-labelledby="reset-heading">
        <h1 id="reset-heading" className={styles.heading}>
          {t('resetHeading')}
        </h1>
        <p role="status">{t('resetDone')}</p>
        <p>
          <Link href="/admin/giris">{t('toSignIn')}</Link>
        </p>
      </section>
    );
  }

  const items = Object.keys(errors.fields).flatMap((id) => {
    const message = text(id);
    return message === undefined ? [] : [{ id, message }];
  });

  return (
    <section className={styles.panel} aria-labelledby="reset-heading">
      <h1 id="reset-heading" className={styles.heading}>
        {t('resetHeading')}
      </h1>
      {rejected ? (
        <p role="alert">{t('invalidLink')}</p>
      ) : (
        <Form
          summaryTitle={tf('summaryTitle')}
          items={items}
          formMessage={errors.form}
          attempt={errors.attempt}
          busy={busy}
          submitLabel={t('resetConfirmSubmit')}
          busyLabel={tf('busy')}
          onSubmit={submit}
        >
          <TextField
            id="newPassword"
            label={t('newPassword')}
            type="password"
            autoComplete="new-password"
            hint={t('passwordHint')}
            value={password}
            onChange={setPassword}
            error={text('newPassword')}
            toggleLabels={{ show: tf('showPassword'), hide: tf('hidePassword') }}
          />
          <TextField
            id="confirm"
            label={t('confirmPassword')}
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={setConfirm}
            error={text('confirm')}
            toggleLabels={{ show: tf('showPassword'), hide: tf('hidePassword') }}
          />
          {factor === 'totp' ? (
            <TextField
              id="totpCode"
              label={t('totpLabel')}
              type="text"
              autoComplete="one-time-code"
              value={totpCode}
              onChange={setTotpCode}
              error={text('totpCode')}
            />
          ) : (
            <TextField
              id="recoveryCode"
              label={t('recoveryLabel')}
              type="text"
              autoComplete="off"
              value={recoveryCode}
              onChange={setRecoveryCode}
              error={text('recoveryCode')}
            />
          )}
        </Form>
      )}
      {!rejected && (
        <button
          type="button"
          className={styles.switch}
          onClick={() => setFactor(factor === 'totp' ? 'recovery' : 'totp')}
        >
          {factor === 'totp' ? t('useRecovery') : t('useTotp')}
        </button>
      )}
    </section>
  );
}
