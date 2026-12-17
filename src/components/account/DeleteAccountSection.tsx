'use client';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { accountDeletionBody } from '@/contracts/account';
import { LOGIN, localePath } from '@/components/auth/paths';
import { Form } from '@/components/forms/Form';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import { passwordFieldKey } from './PasswordSection';
import { accountRequest } from './request';
import styles from '@/components/orders/Orders.module.css';

/** Delete account: opens a password confirmation, then sends the visitor to the signed-out confirmation page. */
export function DeleteAccountSection() {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations('auth.account.deletion');
  const tf = useTranslations('forms');
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [currentPassword, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const errors = useFormErrors(tf);

  async function submit() {
    errors.clear();
    const checked = validateWith(accountDeletionBody, { currentPassword });
    if (!checked.ok || currentPassword === '') {
      return errors.fail({ currentPassword: 'required' });
    }
    setBusy(true);
    const result = await accountRequest('POST', '/api/v1/account/deletion', checked.data);
    if (result.ok) {
      router.replace(localePath(locale, '/hesab/hesab-silindi'));
      router.refresh();
      return;
    }
    setBusy(false);
    if (result.failure.kind === 'unauthenticated') {
      router.replace(localePath(locale, LOGIN));
      return;
    }
    errors.failWith(result.failure, { fieldKey: passwordFieldKey });
  }

  const message = errors.fields['currentPassword']
    ? tf(errors.fields['currentPassword'])
    : undefined;

  return (
    <section className={`${styles.block} ${styles.section}`} aria-labelledby={titleId}>
      <h2 id={titleId}>{t('title')}</h2>
      <p>{t('warning')}</p>
      {open ? (
        <Form
          summaryTitle={tf('summaryTitle')}
          items={
            message === undefined
              ? []
              : [{ id: 'deletion-currentPassword', message: `${t('password')}: ${message}` }]
          }
          formMessage={errors.form}
          attempt={errors.attempt}
          busy={busy}
          submitLabel={t('confirm')}
          busyLabel={tf('busy')}
          onSubmit={submit}
        >
          <TextField
            id="deletion-currentPassword"
            label={t('password')}
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={setPassword}
            error={message}
            toggleLabels={{ show: tf('showPassword'), hide: tf('hidePassword') }}
          />
          <button
            type="button"
            className={styles.action}
            disabled={busy}
            onClick={() => {
              setOpen(false);
              setPassword('');
              errors.clear();
            }}
          >
            {t('cancel')}
          </button>
        </Form>
      ) : (
        <button type="button" className={styles.danger} onClick={() => setOpen(true)}>
          {t('start')}
        </button>
      )}
    </section>
  );
}
