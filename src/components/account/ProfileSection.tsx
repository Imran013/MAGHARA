'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { profilePatchBody, type AccountProfile } from '@/contracts/account';
import { CheckboxField } from '@/components/forms/CheckboxField';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import formStyles from '@/components/forms/Form.module.css';
import { accountRequest } from './request';
import styles from './Account.module.css';

export function ProfileSection({
  profile,
  onSaved,
  onSignedOut,
}: {
  profile: AccountProfile;
  onSaved: (profile: AccountProfile) => void;
  onSignedOut: () => void;
}) {
  const t = useTranslations('auth.account.profile');
  const tf = useTranslations('forms');
  const [fullName, setFullName] = useState(profile.fullName);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [preferredLocale, setLocale] = useState(profile.preferredLocale);
  const [marketingConsent, setMarketing] = useState(profile.marketingConsent);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const errors = useFormErrors(tf);

  async function submit() {
    errors.clear();
    setSaved(false);
    const checked = validateWith(profilePatchBody, {
      fullName,
      phone: phone.trim() === '' ? null : phone,
      preferredLocale,
      marketingConsent,
    });
    if (!checked.ok) return errors.fail(checked.errors);
    setBusy(true);
    const result = await accountRequest<AccountProfile>('PATCH', '/api/v1/account', checked.data);
    setBusy(false);
    if (result.ok) {
      setFullName(result.data.fullName);
      setPhone(result.data.phone ?? '');
      setSaved(true);
      onSaved(result.data);
    } else if (result.failure.kind === 'unauthenticated') onSignedOut();
    else errors.failWith(result.failure, { fieldKey: fieldMessageKey });
  }

  const text = (field: string) => (errors.fields[field] ? tf(errors.fields[field]) : undefined);
  const labels = { fullName: t('fullName'), phone: t('phone') };
  const items = (['fullName', 'phone'] as const).flatMap((field) => {
    const message = text(field);
    return message === undefined
      ? []
      : [{ id: `profile-${field}`, message: `${labels[field]}: ${message}` }];
  });

  return (
    <section className={styles.section} aria-labelledby="profile-title">
      <h2 id="profile-title">{t('title')}</h2>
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
          id="profile-fullName"
          label={t('fullName')}
          autoComplete="name"
          value={fullName}
          onChange={setFullName}
          error={text('fullName')}
        />
        <TextField
          id="profile-phone"
          label={t('phone')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          hint={t('phoneHint')}
          value={phone}
          onChange={setPhone}
          error={text('phone')}
        />
        <div className={formStyles.field}>
          <label className={formStyles.label} htmlFor="profile-locale">
            {t('language')}
          </label>
          <select
            id="profile-locale"
            className={`${formStyles.input} ${styles.select}`}
            value={preferredLocale}
            onChange={(event) => setLocale(event.target.value)}
          >
            <option value="az" lang="az">
              {'Azərbaycan dili'}
            </option>
            <option value="en" lang="en">
              {'English'}
            </option>
          </select>
        </div>
        <CheckboxField id="profile-marketing" checked={marketingConsent} onChange={setMarketing}>
          {t('marketing')}
        </CheckboxField>
      </Form>
      <p role="status" className={styles.success}>
        {saved ? t('saved') : ''}
      </p>
    </section>
  );
}
