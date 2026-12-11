'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { loginBody } from '@/contracts/customer-auth';
import { api } from '@/components/forms/api';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import { ACCOUNT, FIELD_PARAMS, localePath, REGISTER, RESET } from './paths';
import styles from './Auth.module.css';

export function LoginForm() {
  const locale = useLocale();
  const router = useRouter();
  const t = useTranslations('auth.login');
  const tf = useTranslations('forms');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const errors = useFormErrors(tf);

  async function submit() {
    errors.clear();
    const checked = validateWith(loginBody, { email, password });
    if (!checked.ok) {
      errors.fail(checked.errors);
      return;
    }
    setBusy(true);
    const result = await api('POST', '/api/v1/auth/login', checked.data);
    if (result.ok) {
      router.replace(localePath(locale, ACCOUNT));
      router.refresh();
      return;
    }
    setBusy(false);
    // 401 is one generic answer for unknown address, wrong password and locked account (SEC-25).
    errors.failWith(result.failure, { fieldKey: fieldMessageKey, unauthenticated: t('failed') });
  }

  const text = (field: string) =>
    errors.fields[field] ? tf(errors.fields[field], FIELD_PARAMS) : undefined;
  const items = [
    { id: 'email', message: text('email') },
    { id: 'password', message: text('password') },
  ].filter((i): i is { id: string; message: string } => i.message !== undefined);

  return (
    <>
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
          id="email"
          label={t('email')}
          type="email"
          inputMode="email"
          autoComplete="username"
          value={email}
          onChange={setEmail}
          error={text('email')}
        />
        <TextField
          id="password"
          label={t('password')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          error={text('password')}
          toggleLabels={{ show: tf('showPassword'), hide: tf('hidePassword') }}
        />
      </Form>
      <div className={styles.links}>
        <Link className="mg-link-nav" href={localePath(locale, RESET)}>{t('forgot')}</Link>
        <Link className="mg-link-nav" href={localePath(locale, REGISTER)}>{t('noAccount')}</Link>
      </div>
    </>
  );
}
