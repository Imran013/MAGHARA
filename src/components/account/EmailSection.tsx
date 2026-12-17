'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { emailChangeBody } from '@/contracts/account';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey, type FormKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import { accountRequest } from './request';
import styles from './Account.module.css';

const emailFieldKey = (field: string, code: string): FormKey =>
  code === 'invalid_password'
    ? 'wrongPassword'
    : field === 'newEmail'
      ? 'email'
      : fieldMessageKey(field, code);

export function EmailSection({ onSignedOut }: { onSignedOut: () => void }) {
  const t = useTranslations('auth.account.emailChange');
  const tf = useTranslations('forms');
  const [newEmail, setNewEmail] = useState('');
  const [currentPassword, setCurrent] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const errors = useFormErrors(tf);

  async function submit() {
    errors.clear();
    setSent(false);
    const checked = validateWith(emailChangeBody, { newEmail, currentPassword });
    if (!checked.ok) {
      const fields = { ...checked.errors };
      if (fields['newEmail'] !== undefined) {
        fields['newEmail'] = newEmail.trim() === '' ? 'required' : 'email';
      }
      return errors.fail({
        ...fields,
        ...(currentPassword === '' ? { currentPassword: 'required' as const } : {}),
      });
    }
    setBusy(true);
    const result = await accountRequest('POST', '/api/v1/account/email-change', checked.data);
    setBusy(false);
    if (result.ok) {
      setCurrent('');
      setNewEmail('');
      setSent(true);
    } else if (result.failure.kind === 'unauthenticated') onSignedOut();
    else errors.failWith(result.failure, { fieldKey: emailFieldKey });
  }

  const text = (field: string) => (errors.fields[field] ? tf(errors.fields[field]) : undefined);
  const labels = { newEmail: t('new'), currentPassword: t('current') };
  const items = (['newEmail', 'currentPassword'] as const).flatMap((field) => {
    const message = text(field);
    return message === undefined
      ? []
      : [{ id: `email-${field}`, message: `${labels[field]}: ${message}` }];
  });

  return (
    <section className={styles.section} aria-labelledby="email-title">
      <h2 id="email-title">{t('title')}</h2>
      <Form
        summaryTitle={tf('summaryTitle')}
        items={items}
        formMessage={errors.form}
        attempt={errors.attempt}
        busy={busy}
        submitLabel={t('submit')}
        busyLabel={tf('busy')}
        onSubmit={submit}
      >
        <TextField
          id="email-newEmail"
          label={t('new')}
          type="email"
          inputMode="email"
          autoComplete="email"
          hint={t('hint')}
          value={newEmail}
          onChange={setNewEmail}
          error={text('newEmail')}
        />
        <TextField
          id="email-currentPassword"
          label={t('current')}
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={setCurrent}
          error={text('currentPassword')}
          toggleLabels={{ show: tf('showPassword'), hide: tf('hidePassword') }}
        />
      </Form>
      <p role="status" className={styles.success}>
        {sent ? t('sent') : ''}
      </p>
    </section>
  );
}
