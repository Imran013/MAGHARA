'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { passwordChangeBody } from '@/contracts/account';
import { FIELD_PARAMS } from '@/components/auth/paths';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey, type FormKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import { accountRequest } from './request';
import styles from './Account.module.css';

export const passwordFieldKey = (field: string, code: string): FormKey =>
  code === 'invalid_password' ? 'wrongPassword' : fieldMessageKey(field, code);

export function PasswordSection({ onSignedOut }: { onSignedOut: () => void }) {
  const t = useTranslations('auth.account.password');
  const tf = useTranslations('forms');
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const errors = useFormErrors(tf);

  async function submit() {
    errors.clear();
    setSaved(false);
    const checked = validateWith(passwordChangeBody, { currentPassword, newPassword });
    if (!checked.ok) {
      // An empty current password is "required", not a length rule of the new one.
      return errors.fail({
        ...checked.errors,
        ...(currentPassword === '' ? { currentPassword: 'required' as const } : {}),
      });
    }
    setBusy(true);
    const result = await accountRequest('POST', '/api/v1/account/password', checked.data);
    setBusy(false);
    if (result.ok) {
      setCurrent('');
      setNew('');
      setSaved(true);
    } else if (result.failure.kind === 'unauthenticated') onSignedOut();
    else errors.failWith(result.failure, { fieldKey: passwordFieldKey });
  }

  const text = (field: string) =>
    errors.fields[field] ? tf(errors.fields[field], FIELD_PARAMS) : undefined;
  const labels = { currentPassword: t('current'), newPassword: t('new') };
  const items = (['currentPassword', 'newPassword'] as const).flatMap((field) => {
    const message = text(field);
    return message === undefined
      ? []
      : [{ id: `password-${field}`, message: `${labels[field]}: ${message}` }];
  });
  const toggle = { show: tf('showPassword'), hide: tf('hidePassword') };

  return (
    <section className={styles.section} aria-labelledby="password-title">
      <h2 id="password-title">{t('title')}</h2>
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
          id="password-currentPassword"
          label={t('current')}
          type="password"
          autoComplete="current-password"
          value={currentPassword}
          onChange={setCurrent}
          error={text('currentPassword')}
          toggleLabels={toggle}
        />
        <TextField
          id="password-newPassword"
          label={t('new')}
          type="password"
          autoComplete="new-password"
          hint={t('hint', FIELD_PARAMS)}
          value={newPassword}
          onChange={setNew}
          error={text('newPassword')}
          toggleLabels={toggle}
        />
      </Form>
      <p role="status" className={styles.success}>
        {saved ? t('saved') : ''}
      </p>
    </section>
  );
}
