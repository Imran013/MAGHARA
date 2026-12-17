'use client';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { accountRequest } from '@/components/account/request';
import { ACCOUNT, FIELD_PARAMS, localePath } from '@/components/auth/paths';
import { Form } from '@/components/forms/Form';
import { fieldMessageKey, type FormKey } from '@/components/forms/messages';
import { TextField } from '@/components/forms/TextField';
import { useFormErrors } from '@/components/forms/useFormErrors';
import { validateWith } from '@/components/forms/validate';
import { orderLookupBody, type OrderDetailView } from '@/contracts/orders';
import { OrderDetail } from './OrderDetail';
import styles from './Orders.module.css';

type Contact = 'email' | 'phone';

/** Guest lookup: order number plus the email or phone given at checkout. Shows the masked view. */
export function LookupForm() {
  const locale = useLocale();
  const t = useTranslations('orders.lookup');
  const tf = useTranslations('forms');
  const [orderNumber, setOrderNumber] = useState('');
  const [contact, setContact] = useState<Contact>('email');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [order, setOrder] = useState<OrderDetailView | null>(null);
  const errors = useFormErrors(tf);
  const result = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (order) result.current?.focus();
  }, [order]);

  async function submit() {
    errors.clear();
    const body = { orderNumber: orderNumber.trim().toUpperCase(), [contact]: value };
    const checked = validateWith(orderLookupBody, body);
    if (!checked.ok) {
      return errors.fail({
        ...checked.errors,
        ...(value.trim() === '' ? { [contact]: 'required' as FormKey } : {}),
      });
    }
    setBusy(true);
    const response = await accountRequest<OrderDetailView>(
      'POST',
      '/api/v1/orders/lookup',
      checked.data,
    );
    setBusy(false);
    if (response.ok) return setOrder(response.data);
    if (response.status === 404) return errors.fail({}, t('notFound'));
    errors.failWith(response.failure, {
      fieldKey: (field, code) =>
        field === 'orderNumber' ? 'invalid' : fieldMessageKey(field, code),
      unauthenticated: t('notFound'),
    });
  }

  if (order) {
    return (
      <div className={styles.stack}>
        <h2 ref={result} tabIndex={-1}>
          {order.orderNumber}
        </h2>
        <OrderDetail order={order} />
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.action}
            onClick={() => {
              setOrder(null);
              setValue('');
            }}
          >
            {t('again')}
          </button>
          <Link className={styles.action} href={localePath(locale, ACCOUNT)}>
            {t('accountLink')}
          </Link>
        </div>
      </div>
    );
  }

  const text = (field: string) =>
    errors.fields[field]
      ? field === 'orderNumber' && errors.fields[field] === 'invalid'
        ? t('orderNumberInvalid')
        : tf(errors.fields[field], FIELD_PARAMS)
      : undefined;
  const labels: Record<string, string> = {
    orderNumber: t('orderNumber'),
    email: t('email'),
    phone: t('phone'),
  };
  const items = ['orderNumber', contact].flatMap((field) => {
    const message = text(field);
    return message === undefined
      ? []
      : [{ id: `lookup-${field}`, message: `${labels[field]}: ${message}` }];
  });

  return (
    <div className={styles.stack}>
      <p>{t('intro')}</p>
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
          id="lookup-orderNumber"
          label={t('orderNumber')}
          hint={t('orderNumberHint')}
          autoComplete="off"
          value={orderNumber}
          onChange={setOrderNumber}
          error={text('orderNumber')}
        />
        <fieldset className={styles.radios}>
          <legend>{t('contactType')}</legend>
          {(['email', 'phone'] as const).map((kind) => (
            <label key={kind} className={styles.radio}>
              <input
                type="radio"
                name="lookup-contact"
                value={kind}
                checked={contact === kind}
                onChange={() => {
                  setContact(kind);
                  setValue('');
                  errors.clear();
                }}
              />
              {kind === 'email' ? t('byEmail') : t('byPhone')}
            </label>
          ))}
        </fieldset>
        {contact === 'email' ? (
          <TextField
            id="lookup-email"
            label={t('email')}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={value}
            onChange={setValue}
            error={text('email')}
          />
        ) : (
          <TextField
            id="lookup-phone"
            label={t('phone')}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            hint={t('phoneHint')}
            value={value}
            onChange={setValue}
            error={text('phone')}
          />
        )}
      </Form>
    </div>
  );
}
