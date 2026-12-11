'use client';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { registerBody } from '@/contracts/customer-auth';
import { api } from '@/components/forms/api';
import { CheckboxField } from '@/components/forms/CheckboxField';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import { Link as IntlLink } from '@/i18n/navigation';
import { FIELD_PARAMS, localePath, LOGIN } from './paths';
import styles from './Auth.module.css';

const FIELD_ORDER = ['fullName', 'email', 'phone', 'password', 'termsAccepted'] as const;

export function RegisterForm() {
  const locale = useLocale();
  const t = useTranslations('auth.register');
  const tf = useTranslations('forms');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [termsAccepted, setTerms] = useState(false);
  // ADR-021: marketing consent is never pre-ticked.
  const [marketingConsent, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const errors = useFormErrors(tf);

  async function submit() {
    errors.clear();
    const checked = validateWith(registerBody, {
      email,
      password,
      fullName,
      ...(phone.trim() === '' ? {} : { phone }),
      termsAccepted,
      marketingConsent,
      locale: locale === 'en' ? 'en' : 'az',
    });
    if (!checked.ok) {
      errors.fail(checked.errors);
      return;
    }
    setBusy(true);
    const result = await api('POST', '/api/v1/auth/register', checked.data);
    setBusy(false);
    if (result.ok) {
      setSentTo(email.trim());
      return;
    }
    errors.failWith(result.failure, { fieldKey: fieldMessageKey });
  }

  if (sentTo !== null) {
    return (
      <div className={styles.status} role="status">
        <h2>{t('sentTitle')}</h2>
        <p className={styles.lead}>{t('sentText', { email: sentTo })}</p>
        <Link className={styles.inline} href={localePath(locale, LOGIN)}>
          {t('toLogin')}
        </Link>
      </div>
    );
  }

  const text = (field: string) =>
    errors.fields[field] ? tf(errors.fields[field], FIELD_PARAMS) : undefined;
  const items = FIELD_ORDER.flatMap((id) => {
    const message = text(id);
    return message === undefined ? [] : [{ id, message }];
  });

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
          id="fullName"
          label={t('fullName')}
          autoComplete="name"
          value={fullName}
          onChange={setFullName}
          error={text('fullName')}
        />
        <TextField
          id="email"
          label={t('email')}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          onChange={setEmail}
          error={text('email')}
        />
        <TextField
          id="phone"
          label={t('phone')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          hint={t('phoneHint')}
          value={phone}
          onChange={setPhone}
          error={text('phone')}
        />
        <TextField
          id="password"
          label={t('password')}
          type="password"
          autoComplete="new-password"
          hint={t('passwordHint', FIELD_PARAMS)}
          value={password}
          onChange={setPassword}
          error={text('password')}
          toggleLabels={{ show: tf('showPassword'), hide: tf('hidePassword') }}
        />
        <CheckboxField
          id="termsAccepted"
          checked={termsAccepted}
          onChange={setTerms}
          error={text('termsAccepted')}
        >
          {t.rich('terms', {
            terms: (chunks) => (
              <IntlLink href="/istifade-sertleri" target="_blank">
                {chunks}
              </IntlLink>
            ),
            privacy: (chunks) => (
              <IntlLink href="/mexfilik-siyaseti" target="_blank">
                {chunks}
              </IntlLink>
            ),
          })}
        </CheckboxField>
        <CheckboxField id="marketingConsent" checked={marketingConsent} onChange={setMarketing}>
          {t('marketing')}
        </CheckboxField>
      </Form>
      <div className={styles.links}>
        <Link className="mg-link-nav" href={localePath(locale, LOGIN)}>{t('haveAccount')}</Link>
      </div>
    </>
  );
}
