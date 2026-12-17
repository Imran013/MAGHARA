'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { addressCreateBody, type CustomerAddress } from '@/contracts/account';
import { CheckboxField } from '@/components/forms/CheckboxField';
import { Form } from '@/components/forms/Form';
import { failureMessage, fieldMessageKey, type FormKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith, type FieldErrors } from '@/components/forms/validate';
import formStyles from '@/components/forms/Form.module.css';
import { accountRequest } from './request';
import styles from './Account.module.css';

const FIELDS = [
  'label',
  'recipientName',
  'phone',
  'city',
  'district',
  'streetLine',
  'building',
  'apartment',
  'notes',
] as const;
type Field = (typeof FIELDS)[number];
const REQUIRED = new Set<Field>(['recipientName', 'phone', 'city', 'streetLine']);
const AUTOCOMPLETE: Partial<Record<Field, string>> = {
  recipientName: 'name',
  phone: 'tel',
  city: 'address-level2',
  district: 'address-level3',
  streetLine: 'street-address',
};

/** The shared name messages do not fit address lines. */
const addressKey = (key: FormKey): FormKey =>
  key === 'nameChars' || key === 'nameLong' ? 'invalid' : key;

export function AddressForm({
  address,
  onDone,
  onCancel,
  onGone,
  onLimit,
  onUncertain,
  onSignedOut,
}: {
  /** `null` adds a new address. */
  address: CustomerAddress | null;
  onDone: () => void;
  onCancel: () => void;
  onGone: () => void;
  onLimit: () => void;
  /** A create whose outcome is unknown: POST is not idempotent, so re-read the list. */
  onUncertain: () => void;
  onSignedOut: () => void;
}) {
  const t = useTranslations('auth.account.addresses');
  const tf = useTranslations('forms');
  const [values, setValues] = useState(
    () => Object.fromEntries(FIELDS.map((f) => [f, address?.[f] ?? ''])) as Record<Field, string>,
  );
  const [isDefault, setDefault] = useState(address?.isDefault ?? false);
  const [busy, setBusy] = useState(false);
  const errors = useFormErrors(tf);

  useEffect(() => {
    document.getElementById('address-label')?.focus();
  }, []);

  async function submit() {
    errors.clear();
    const checked = validateWith(addressCreateBody, {
      ...Object.fromEntries(
        FIELDS.map((f) => [f, !REQUIRED.has(f) && values[f].trim() === '' ? null : values[f]]),
      ),
      isDefault,
    });
    if (!checked.ok) {
      const mapped: FieldErrors = {};
      for (const [field, key] of Object.entries(checked.errors)) mapped[field] = addressKey(key);
      return errors.fail(mapped);
    }
    setBusy(true);
    const result = address
      ? await accountRequest('PATCH', `/api/v1/account/addresses/${address.id}`, checked.data)
      : await accountRequest('POST', '/api/v1/account/addresses', checked.data);
    setBusy(false);
    if (result.ok) return onDone();
    if (result.failure.kind === 'unauthenticated') return onSignedOut();
    if (result.status === 404) return onGone();
    if (result.status === 409) return onLimit();
    if (result.failure.kind === 'field') {
      return errors.failWith(result.failure, {
        fieldKey: (field, code) => addressKey(fieldMessageKey(field, code)),
      });
    }
    errors.fail({}, failureMessage(result.failure, tf));
    if (!address) onUncertain();
  }

  const text = (field: Field) => (errors.fields[field] ? tf(errors.fields[field]) : undefined);
  const items = FIELDS.flatMap((field) => {
    const message = text(field);
    return message === undefined
      ? []
      : [{ id: `address-${field}`, message: `${t(`fields.${field}`)}: ${message}` }];
  });

  return (
    <div className={styles.editor}>
      <h3>{address ? t('editTitle') : t('addTitle')}</h3>
      <Form
        summaryTitle={tf('summaryTitle')}
        items={items}
        formMessage={errors.form}
        attempt={errors.attempt}
        busy={busy}
        submitLabel={t('save')}
        busyLabel={tf('busy')}
        onSubmit={submit}
      >
        {FIELDS.map((field) => {
          const id = `address-${field}`;
          const error = text(field);
          if (field === 'notes') {
            return (
              <div key={field} className={formStyles.field}>
                <label className={formStyles.label} htmlFor={id}>
                  {t('fields.notes')}
                </label>
                <textarea
                  id={id}
                  className={`${formStyles.input} ${styles.textarea}`}
                  rows={3}
                  value={values.notes}
                  onChange={(event) => setValues((v) => ({ ...v, notes: event.target.value }))}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${id}-error` : undefined}
                />
                {error ? (
                  <p className={formStyles.error} id={`${id}-error`}>
                    {error}
                  </p>
                ) : null}
              </div>
            );
          }
          return (
            <TextField
              key={field}
              id={id}
              label={t(`fields.${field}`)}
              type={field === 'phone' ? 'tel' : 'text'}
              autoComplete={AUTOCOMPLETE[field] ?? 'off'}
              value={values[field]}
              onChange={(value) => setValues((v) => ({ ...v, [field]: value }))}
              error={error}
              {...(field === 'phone' ? { inputMode: 'tel' as const, hint: t('phoneHint') } : {})}
            />
          );
        })}
        <CheckboxField id="address-isDefault" checked={isDefault} onChange={setDefault}>
          {t('makeDefault')}
        </CheckboxField>
      </Form>
      <button type="button" className={styles.secondary} disabled={busy} onClick={onCancel}>
        {t('cancel')}
      </button>
    </div>
  );
}
