'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { staffInviteAcceptBody } from '@/contracts/staff-auth';
import { api } from '@/components/forms/api';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import styles from './SignIn.module.css';
import { isTokenRejected } from './staff-auth-flow';
import { useFragmentToken } from './useFragmentToken';

/** Invite link landing page: sets the first password. Signing in and enrolment follow (see SignInForm). */
export function StaffInvite() {
  const t = useTranslations('admin.staffAuth');
  const tf = useTranslations('forms');
  const link = useFragmentToken();
  const errors = useFormErrors(tf);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [rejected, setRejected] = useState(false);

  const text = (field: string) => (errors.fields[field] ? tf(errors.fields[field]) : undefined);
  const invalid = link.ready && (link.token === null || rejected);

  async function submit() {
    errors.clear();
    const token = link.token;
    if (token === null) return;
    if (password !== confirm) return errors.fail({ confirm: 'mismatch' });
    const checked = validateWith(staffInviteAcceptBody, { token, newPassword: password });
    if (!checked.ok) return errors.fail(checked.errors);
    setBusy(true);
    const result = await api('POST', '/api/v1/admin/auth/invite/accept', checked.data);
    setBusy(false);
    if (result.ok) return setDone(true);
    if (isTokenRejected(result.failure)) return setRejected(true);
    errors.failWith(result.failure, { fieldKey: fieldMessageKey });
  }

  const items = Object.keys(errors.fields).flatMap((id) => {
    const message = text(id);
    return message === undefined ? [] : [{ id, message }];
  });

  return (
    <section className={styles.panel} aria-labelledby="invite-heading">
      <h1 id="invite-heading" className={styles.heading}>
        {t('inviteHeading')}
      </h1>
      {invalid && <p role="alert">{t('invalidLink')}</p>}
      {link.ready && !invalid && !done && (
        <Form
          summaryTitle={tf('summaryTitle')}
          items={items}
          formMessage={errors.form}
          attempt={errors.attempt}
          busy={busy}
          submitLabel={t('inviteSubmit')}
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
        </Form>
      )}
      {done && (
        <>
          <p role="status">{t('inviteDone')}</p>
          <p>
            <Link href="/admin/giris">{t('toSignIn')}</Link>
          </p>
        </>
      )}
    </section>
  );
}
