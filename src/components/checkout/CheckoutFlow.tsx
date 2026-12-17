'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import cartStyles from '@/components/cart/Cart.module.css';
import { LineList, useMoney } from '@/components/cart/LineSummary';
import { CheckboxField } from '@/components/forms/CheckboxField';
import { Form } from '@/components/forms/Form';
import { TextField } from '@/components/forms/TextField';
import type { ViewCart } from '@/components/cart/promotion';
import { AGE_ATTESTATION_VERSION, checkoutOrderBody, type PlacedOrder } from '@/contracts/checkout';
import type { DeliveryQuote } from '@/contracts/delivery';
import { Link, useRouter } from '@/i18n/navigation';
import { call, getCart } from '@/lib/cart-ui/api';
import {
  ADDRESS_FIELDS,
  addressOf,
  fieldOfPointer,
  stepOfField,
  type Values,
} from '@/lib/cart-ui/checkout';

type Step = 1 | 2 | 3;
type Errors = Record<string, string>;

const EMPTY: Values = {
  name: '',
  email: '',
  phone: '',
  city: '',
  district: '',
  streetLine: '',
  building: '',
  apartment: '',
  notes: '',
};

export function CheckoutFlow() {
  const t = useTranslations('checkout');
  const c = useTranslations('cart');
  const locale = useLocale();
  const router = useRouter();
  const money = useMoney();

  const [cart, setCart] = useState<ViewCart | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [step, setStep] = useState<Step>(1);
  const [values, setValues] = useState<Values>(EMPTY);
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [methodId, setMethodId] = useState('');
  const [pointId, setPointId] = useState('');
  const [terms, setTerms] = useState(false);
  const [age, setAge] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ fields: Errors; form: string | null; attempt: number }>({
    fields: {},
    form: null,
    attempt: 0,
  });
  const [signIn, setSignIn] = useState(false);
  const [open, setOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  // One key per order body: a retry after a lost response replays, an edited order is new.
  const idem = useRef<{ body: string; key: string } | null>(null);

  const load = useCallback(async () => {
    const res = await getCart(locale);
    if (res.ok) setCart(res.data);
    setLoadFailed(!res.ok);
    return res.ok ? res.data : null;
  }, [locale]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setOpen(window.matchMedia('(min-width: 64rem)').matches);
      // Entered data lives only in memory, so a reload always starts at the first step.
      window.history.replaceState(null, '', '?step=1');
      void load();
    });
    const onPop = () => {
      const n = Number(new URLSearchParams(window.location.search).get('step'));
      focusHeading.current = true;
      setErrors((e) => ({ ...e, fields: {}, form: null, attempt: 0 }));
      setStep(n === 2 || n === 3 ? n : 1);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('popstate', onPop);
    };
  }, [load]);

  useEffect(() => {
    if (focusHeading.current) {
      focusHeading.current = false;
      heading.current?.focus();
    }
  }, [step]);

  // The form is replaced when the cart stops being orderable: move focus to the explanation.
  const blockedRef = useRef<HTMLDivElement>(null);
  const blocked = cart !== null && (cart.lines.length === 0 || cart.hasIssues);
  useEffect(() => {
    if (blocked) blockedRef.current?.focus();
  }, [blocked]);

  const fail = (fields: Errors, form: string | null = null) =>
    setErrors((e) => ({ fields, form, attempt: e.attempt + 1 }));
  // `attempt: 0` so a freshly mounted step does not pull focus to the summary.
  const clear = () => setErrors({ fields: {}, form: null, attempt: 0 });

  function go(next: Step, focus = true) {
    clear();
    focusHeading.current = focus;
    if (next !== step) window.history.pushState(null, '', `?step=${next}`);
    setStep(next);
    window.scrollTo({ top: 0 });
  }

  const method = quote?.methods.find((m) => m.methodId === methodId) ?? null;
  // The server quotes the total per method (discount and free delivery included).
  const discountMinor = method ? method.discount.amountMinor : (cart?.discountMinor ?? 0);
  const deliveryDiscount = method?.deliveryDiscount.amountMinor ?? 0;
  const total = method ? method.total.amountMinor : null;
  const restricted = cart?.lines.some((l) => l.ageRestricted) ?? false;

  const set = (field: keyof Values) => (value: string) => {
    setValues((v) => ({ ...v, [field]: value }));
    // The zone depends on the address, so the offered methods are stale.
    if (field === 'city' || field === 'district') setQuote(null);
  };

  const failureText = (status: number) => (status === 429 ? t('rateLimited') : t('failed'));

  async function fetchQuote(): Promise<DeliveryQuote | null> {
    const res = await call<DeliveryQuote>('POST', `/api/v1/delivery/quote?locale=${locale}`, {
      address: addressOf(values),
    });
    if (res.ok) {
      setQuote(res.data);
      const only = res.data.methods.length === 1 ? res.data.methods[0] : undefined;
      if (only) setMethodId(only.methodId);
      return res.data;
    }
    const fields: Errors = {};
    for (const e of res.errors) {
      const field = fieldOfPointer(e.pointer);
      if (field) fields[field] = t('invalid');
    }
    fail(fields, Object.keys(fields).length > 0 ? null : failureText(res.status));
    return null;
  }

  function submitContact() {
    const shape = checkoutOrderBody.shape.contact.shape;
    const fields: Errors = {};
    for (const key of ['name', 'email', 'phone'] as const) {
      if (values[key].trim() === '') fields[key] = t('required');
      else if (!shape[key].safeParse(values[key].trim()).success) fields[key] = t('invalid');
    }
    if (Object.keys(fields).length > 0) fail(fields);
    else go(2);
  }

  async function submitDelivery() {
    const fields: Errors = {};
    if (values.city.trim() === '') fields['city'] = t('required');
    if (quote && quote.methods.length > 0 && !method) fields['method'] = t('methodRequired');
    if (method?.type === 'courier' && values.streetLine.trim() === '') {
      fields['streetLine'] = t('required');
    }
    if (method?.type === 'pickup' && !method.pickupPoints.some((p) => p.id === pointId)) {
      fields['point'] = t('pickupRequired');
    }
    if (Object.keys(fields).length > 0) return fail(fields);
    if (!quote || quote.methods.length === 0) {
      clear();
      setBusy(true);
      await fetchQuote();
      setBusy(false);
      return;
    }
    if (method) go(3);
  }

  async function place() {
    if (!method || total === null) return go(2);
    const fields: Errors = {};
    if (restricted && !age) fields['age'] = t('ageRequired');
    if (!terms) fields['terms'] = t('termsRequired');
    if (Object.keys(fields).length > 0) return fail(fields);
    clear();
    setSignIn(false);
    setBusy(true);
    const body = {
      contact: {
        name: values.name.trim(),
        email: values.email.trim(),
        phone: values.phone.trim(),
      },
      deliveryMethodId: method.methodId,
      ...(method.type === 'pickup' ? { pickupPointId: pointId } : {}),
      address: addressOf(values),
      expectedTotalMinor: total,
      termsAccepted: true,
      locale,
      ...(restricted
        ? { ageAttestation: { confirmed: true, version: AGE_ATTESTATION_VERSION } }
        : {}),
    };
    const json = JSON.stringify(body);
    if (idem.current?.body !== json) idem.current = { body: json, key: crypto.randomUUID() };
    const res = await call<PlacedOrder>('POST', '/api/v1/checkout/orders', body, {
      'idempotency-key': idem.current.key,
    });
    if (res.ok) {
      const pay = res.data.paymentRedirectUrl;
      // `replace`: Back must not return to a submitted form.
      if (pay !== null) return window.location.replace(pay);
      router.push({
        pathname: '/sifaris/tesdiq/[orderNumber]',
        params: { orderNumber: res.data.orderNumber },
      });
      return;
    }
    if (res.problem === 'cart-changed' || res.problem === 'out-of-stock') {
      // Show the server's current cart and prices; the buyer confirms again.
      const fresh = await load();
      const next = fresh && fresh.lines.length > 0 ? await fetchQuote() : null;
      setBusy(false);
      setOpen(true);
      if (next && !next.methods.some((m) => m.methodId === method.methodId)) go(2);
      return fail({}, res.problem === 'out-of-stock' ? t('outOfStock') : t('cartChanged'));
    }
    setBusy(false);
    if (res.status === 422) {
      if (res.errors.some((e) => e.code === 'empty_cart')) {
        await load();
        return;
      }
      const wrong: Errors = {};
      let first: Step = 3;
      for (const e of res.errors) {
        const field = fieldOfPointer(e.pointer);
        if (!field) continue;
        wrong[field] = field === 'method' ? t('methodRequired') : t('invalid');
        first = Math.min(first, stepOfField(field)) as Step;
      }
      if (first !== step) go(first, false);
      return fail(wrong, Object.keys(wrong).length > 0 ? null : t('failed'));
    }
    if (res.problem === 'age-attestation-required') return fail({ age: t('ageRequired') });
    if (res.status === 401) {
      setSignIn(true);
      return fail({}, t('signIn'));
    }
    fail({}, res.problem === 'conflict' ? t('conflict') : failureText(res.status));
  }

  if (!cart) {
    return (
      <div className={cartStyles.page}>
        <h1>{t('title')}</h1>
        {loadFailed ? (
          <div className={cartStyles.alert} role="alert">
            <p>{c('loadFailed')}</p>
            <button type="button" className={cartStyles.secondary} onClick={() => void load()}>
              {c('retry')}
            </button>
          </div>
        ) : (
          <div aria-busy="true">
            <p className={cartStyles.vh} role="status">
              {c('loading')}
            </p>
            <div className={cartStyles.skeleton} aria-hidden="true" />
          </div>
        )}
      </div>
    );
  }

  if (blocked) {
    return (
      <div className={cartStyles.page}>
        <h1>{t('title')}</h1>
        <div ref={blockedRef} tabIndex={-1} className={cartStyles.alert} role="alert">
          {errors.form ? <p>{errors.form}</p> : null}
          <p>{cart.lines.length === 0 ? c('emptyTitle') : t('fixCart')}</p>
          <Link href="/sebet" prefetch={false} className={cartStyles.secondary}>
            {t('toCart')}
          </Link>
        </div>
        {cart.lines.length > 0 ? <LineList lines={cart.lines} /> : null}
      </div>
    );
  }

  const field = (id: keyof Values) => ({
    id: `co-${id}`,
    value: values[id],
    onChange: set(id),
    error: errors.fields[id],
  });
  const stepNames = [t('step.1'), t('step.2'), t('step.3')];
  const price = (minor: number) => (minor === 0 ? t('free') : money(minor));
  const labels: Record<string, string> = {
    name: t('name'),
    email: t('email'),
    phone: t('phone'),
    ...Object.fromEntries(ADDRESS_FIELDS.map(([id, label]) => [id, t(label)])),
  };
  // Each summary link names its field; group and checkbox messages already do.
  const items = Object.entries(errors.fields).map(([id, message]) => ({
    id: `co-${id}`,
    message: labels[id] ? `${labels[id]}: ${message}` : message,
  }));
  const needsQuote = !quote || quote.methods.length === 0;

  return (
    <div className={cartStyles.page}>
      <h1>{t('title')}</h1>
      <div className={cartStyles.checkout}>
        <details
          className={cartStyles.aside}
          open={open}
          onToggle={(e) => setOpen(e.currentTarget.open)}
        >
          <summary>{`${t('summary')} · ${money(total ?? cart.subtotal.amountMinor)}`}</summary>
          <div className={cartStyles.asideBody}>
            <LineList lines={cart.lines} />
            <dl className={cartStyles.summary} aria-live="polite">
              <div>
                <dt>{c('subtotal')}</dt>
                <dd>{money(cart.subtotal.amountMinor)}</dd>
              </div>
              {discountMinor > 0 ? (
                <div className={cartStyles.discountRow}>
                  <dt>{c('discount')}</dt>
                  <dd>{`−${money(discountMinor)}`}</dd>
                </div>
              ) : null}
              <div>
                <dt>{c('delivery')}</dt>
                <dd>
                  {!method ? (
                    c('deliveryLater')
                  ) : deliveryDiscount > 0 && deliveryDiscount >= method.price.amountMinor ? (
                    <>
                      <s>{money(method.price.amountMinor)}</s> {t('free')}
                    </>
                  ) : (
                    price(method.price.amountMinor - deliveryDiscount)
                  )}
                </dd>
              </div>
              {total !== null ? (
                <div className={cartStyles.total}>
                  <dt>{t('total')}</dt>
                  <dd>{money(total)}</dd>
                </div>
              ) : null}
            </dl>
            <Link href="/sebet" prefetch={false} className={cartStyles.link}>
              {t('toCart')}
            </Link>
          </div>
        </details>

        <div className={cartStyles.flow}>
          <ol className={cartStyles.steps} aria-label={t('steps')}>
            {stepNames.map((name, i) => (
              <li key={name} aria-current={step === i + 1 ? 'step' : undefined}>
                {`${i + 1}. ${name}`}
              </li>
            ))}
          </ol>
          <h2 ref={heading} tabIndex={-1}>
            {stepNames[step - 1]}
          </h2>
          <Form
            key={step}
            summaryTitle={t('errorTitle')}
            items={items}
            formMessage={errors.form}
            attempt={errors.attempt}
            busy={busy}
            submitLabel={
              step === 3 ? t('place') : step === 2 && needsQuote ? t('showMethods') : t('next')
            }
            busyLabel={step === 3 ? t('placing') : t('loadingMethods')}
            onSubmit={() => {
              if (step === 1) submitContact();
              else if (step === 2) void submitDelivery();
              else void place();
            }}
          >
            {signIn ? (
              <a
                href={locale === 'en' ? '/en/hesab/daxil-ol' : '/hesab/daxil-ol'}
                className={cartStyles.link}
              >
                {t('signInLink')}
              </a>
            ) : null}
            {step === 1 ? (
              <>
                <TextField {...field('name')} label={t('name')} autoComplete="name" />
                <TextField
                  {...field('email')}
                  label={t('email')}
                  type="email"
                  autoComplete="email"
                />
                <TextField
                  {...field('phone')}
                  label={t('phone')}
                  hint={t('phoneHint')}
                  type="tel"
                  autoComplete="tel"
                />
              </>
            ) : null}
            {step === 2 ? (
              <>
                {ADDRESS_FIELDS.map(([id, label, autoComplete]) => (
                  <TextField key={id} {...field(id)} label={t(label)} autoComplete={autoComplete} />
                ))}
                {quote && quote.methods.length === 0 ? (
                  <p className={cartStyles.error} role="alert">
                    {t('noMethods')}
                  </p>
                ) : null}
                {quote && quote.methods.length > 0 ? (
                  <fieldset
                    className={cartStyles.group}
                    aria-describedby={errors.fields['method'] ? 'co-method-error' : undefined}
                  >
                    <legend>{t('methods')}</legend>
                    {quote.methods.map((m, i) => (
                      <label key={m.methodId} className={cartStyles.option}>
                        <input
                          type="radio"
                          name="method"
                          id={i === 0 ? 'co-method' : undefined}
                          checked={m.methodId === methodId}
                          onChange={() => setMethodId(m.methodId)}
                        />
                        <span>
                          <strong>{`${m.name} · ${price(m.price.amountMinor)}`}</strong>
                          {[m.description, m.leadTime].filter(Boolean).map((text) => (
                            <small key={text} className={cartStyles.muted}>
                              {text}
                            </small>
                          ))}
                        </span>
                      </label>
                    ))}
                    {errors.fields['method'] ? (
                      <p id="co-method-error" className={cartStyles.error}>
                        {errors.fields['method']}
                      </p>
                    ) : null}
                  </fieldset>
                ) : null}
                {method?.type === 'pickup' ? (
                  <fieldset
                    className={cartStyles.group}
                    aria-describedby={errors.fields['point'] ? 'co-point-error' : undefined}
                  >
                    <legend>{t('pickup')}</legend>
                    {method.pickupPoints.map((p, i) => (
                      <label key={p.id} className={cartStyles.option}>
                        <input
                          type="radio"
                          name="point"
                          id={i === 0 ? 'co-point' : undefined}
                          checked={p.id === pointId}
                          onChange={() => setPointId(p.id)}
                        />
                        <span>
                          <strong>{p.name}</strong>
                          {[p.address, p.hours].filter(Boolean).map((text) => (
                            <small key={text} className={cartStyles.muted}>
                              {text}
                            </small>
                          ))}
                        </span>
                      </label>
                    ))}
                    {errors.fields['point'] ? (
                      <p id="co-point-error" className={cartStyles.error}>
                        {errors.fields['point']}
                      </p>
                    ) : null}
                  </fieldset>
                ) : null}
                <button
                  type="button"
                  className={`${cartStyles.secondary} ${cartStyles.back}`}
                  onClick={() => go(1)}
                >
                  {t('back')}
                </button>
              </>
            ) : null}
            {step === 3 ? (
              <>
                <dl className={cartStyles.summary}>
                  <div>
                    <dt>{t('step.1')}</dt>
                    <dd>{`${values.name}, ${values.email}, ${values.phone}`}</dd>
                  </div>
                  <div>
                    <dt>{t('step.2')}</dt>
                    <dd>
                      {[
                        method?.name,
                        method?.type === 'pickup'
                          ? method.pickupPoints.find((p) => p.id === pointId)?.name
                          : `${values.city}, ${values.streetLine}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </dd>
                  </div>
                </dl>
                <div className={cartStyles.row}>
                  <button type="button" className={cartStyles.secondary} onClick={() => go(1)}>
                    {t('changeContact')}
                  </button>
                  <button type="button" className={cartStyles.secondary} onClick={() => go(2)}>
                    {t('changeDelivery')}
                  </button>
                </div>
                <p className={cartStyles.muted}>{t('payNext')}</p>
                {restricted ? (
                  <CheckboxField
                    id="co-age"
                    checked={age}
                    onChange={setAge}
                    error={errors.fields['age']}
                  >
                    {t('age')}
                  </CheckboxField>
                ) : null}
                <CheckboxField
                  id="co-terms"
                  checked={terms}
                  onChange={setTerms}
                  error={errors.fields['terms']}
                >
                  {t.rich('terms', {
                    terms: (chunks) => (
                      <Link href="/istifade-sertleri" prefetch={false} target="_blank">
                        {chunks}
                      </Link>
                    ),
                    privacy: (chunks) => (
                      <Link href="/mexfilik-siyaseti" prefetch={false} target="_blank">
                        {chunks}
                      </Link>
                    ),
                  })}
                </CheckboxField>
              </>
            ) : null}
          </Form>
        </div>
      </div>
    </div>
  );
}
