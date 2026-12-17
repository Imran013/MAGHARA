'use client';
import { useTranslations } from 'next-intl';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type {
  AdminPromotionCreateBody,
  AdminPromotionUpdateBody,
  AdminPromotionView,
} from '@/contracts/admin-promotions';
import { adminFetch, type AdminFailure } from '../admin-api';
import { FailureText } from '../admin-states';
import { useStepUp } from '../StepUp';
import {
  bakuToIso,
  isoToBaku,
  kindOf,
  minorToDecimal,
  parseDecimalToMinor,
  parseLimit,
  PROMOTIONS_PATH,
  splitKind,
  valueError,
  type DiscountScope,
  type DiscountType,
} from './promotions-view';
import styles from '../Admin.module.css';
import local from './Promotions.module.css';

type FieldKey =
  'name' | 'value' | 'minOrder' | 'startsAt' | 'endsAt' | 'limitTotal' | 'limitPerCustomer';

interface Draft {
  name: string;
  scope: DiscountScope;
  type: DiscountType;
  value: string;
  minOrder: string;
  startsAt: string;
  endsAt: string;
  isAutomatic: boolean;
  limitTotal: string;
  limitPerCustomer: string;
}

const TYPES: readonly DiscountType[] = ['percent', 'fixed', 'free_delivery'];
const SCOPES: readonly DiscountScope[] = ['order', 'product'];

function initialDraft(p: AdminPromotionView | null, defaultStart: string): Draft {
  if (p === null) {
    return {
      name: '',
      scope: 'order',
      type: 'percent',
      value: '',
      minOrder: '',
      startsAt: defaultStart,
      endsAt: '',
      isAutomatic: false,
      limitTotal: '',
      limitPerCustomer: '',
    };
  }
  const { scope, type } = splitKind(p.kind);
  return {
    name: p.name,
    scope,
    type,
    value: p.value === null ? '' : minorToDecimal(p.value),
    minOrder: p.minOrderMinor === 0 ? '' : minorToDecimal(p.minOrderMinor),
    startsAt: isoToBaku(p.startsAt),
    endsAt: p.endsAt ? isoToBaku(p.endsAt) : '',
    isAutomatic: p.isAutomatic,
    limitTotal: p.usageLimitTotal === null ? '' : String(p.usageLimitTotal),
    limitPerCustomer: p.usageLimitPerCustomer === null ? '' : String(p.usageLimitPerCustomer),
  };
}

/**
 * Create or edit. Draft promotions edit everything; an active one only its name, end time and
 * limits (the API enforces the same); archived ones are read-only. The schedule goes through its own
 * endpoint, so a draft save is two calls that chain the version.
 */
export function PromotionForm({
  promotion,
  defaultStart,
  readOnly,
  onSaved,
}: {
  promotion: AdminPromotionView | null;
  defaultStart: string;
  readOnly: boolean;
  onSaved: (view: AdminPromotionView) => void;
}) {
  const t = useTranslations('admin.promotions');
  const uid = useId();
  const run = useStepUp();
  const [draft, setDraft] = useState(() => initialDraft(promotion, defaultStart));
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [failure, setFailure] = useState<AdminFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  const status = promotion?.status ?? 'draft';
  const restricted = status !== 'draft';
  const locked = readOnly || status === 'archived';
  const kind = kindOf(draft.scope, draft.type);
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setSaved(false);
  };

  function validate():
    | {
        ok: true;
        body: Omit<AdminPromotionCreateBody, 'startsAt'> & { startsAt: string };
      }
    | { ok: false } {
    const next: Partial<Record<FieldKey, string>> = {};
    const name = draft.name.trim();
    if (name === '') next.name = t('errors.nameRequired');
    else if (name.length > 120) next.name = t('errors.nameLong');

    let value: number | null = null;
    if (draft.type !== 'free_delivery') {
      value = parseDecimalToMinor(draft.value);
      if (value === null || valueError(kind, value) !== null) {
        next.value = t(draft.type === 'percent' ? 'errors.percentInvalid' : 'errors.amountInvalid');
      }
    }
    const minOrder = draft.minOrder.trim() === '' ? 0 : parseDecimalToMinor(draft.minOrder);
    if (minOrder === null) next.minOrder = t('errors.amountInvalid');

    const startsAt = bakuToIso(draft.startsAt);
    if (startsAt === null) next.startsAt = t('errors.dateInvalid');
    const endsAt = draft.endsAt === '' ? null : bakuToIso(draft.endsAt);
    if (draft.endsAt !== '' && endsAt === null) next.endsAt = t('errors.dateInvalid');
    else if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      next.endsAt = t('errors.endsBeforeStart');
    }
    const limitTotal = parseLimit(draft.limitTotal);
    if (limitTotal === 'invalid') next.limitTotal = t('errors.limitInvalid');
    const limitPerCustomer = parseLimit(draft.limitPerCustomer);
    if (limitPerCustomer === 'invalid') next.limitPerCustomer = t('errors.limitInvalid');

    setErrors(next);
    const first = (Object.keys(next) as FieldKey[])[0];
    if (first) {
      document.getElementById(`${uid}-${first}`)?.focus();
      return { ok: false };
    }
    return {
      ok: true,
      body: {
        name,
        kind,
        value,
        minOrderMinor: minOrder ?? 0,
        startsAt: startsAt as string,
        endsAt,
        isAutomatic: draft.isAutomatic,
        usageLimitTotal: limitTotal === 'invalid' ? null : limitTotal,
        usageLimitPerCustomer: limitPerCustomer === 'invalid' ? null : limitPerCustomer,
      },
    };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || locked) return;
    setFailure(null);
    setSaved(false);
    const checked = validate();
    if (!checked.ok) return;
    const { body } = checked;
    setBusy(true);
    let result;
    if (promotion === null) {
      result = await run(() => adminFetch<AdminPromotionView>('POST', PROMOTIONS_PATH, { body }));
    } else {
      let version = promotion.version;
      let failed: AdminFailure | null = null;
      if (status === 'draft') {
        const windowChanged =
          body.startsAt !== promotion.startsAt || body.endsAt !== promotion.endsAt;
        if (windowChanged) {
          const sched = await run(() =>
            adminFetch<AdminPromotionView>('POST', `${PROMOTIONS_PATH}/${promotion.id}/schedule`, {
              body: { version, startsAt: body.startsAt, endsAt: body.endsAt },
            }),
          );
          if (sched.ok) version = sched.data.version;
          else failed = sched;
        }
      }
      if (failed) {
        setBusy(false);
        setFailure(failed);
        return;
      }
      const patch: AdminPromotionUpdateBody =
        status === 'draft'
          ? {
              version,
              name: body.name,
              kind: body.kind,
              value: body.value,
              minOrderMinor: body.minOrderMinor,
              isAutomatic: body.isAutomatic,
              usageLimitTotal: body.usageLimitTotal,
              usageLimitPerCustomer: body.usageLimitPerCustomer,
            }
          : {
              version,
              name: body.name,
              endsAt: body.endsAt,
              usageLimitTotal: body.usageLimitTotal,
              usageLimitPerCustomer: body.usageLimitPerCustomer,
            };
      result = await run(() =>
        adminFetch<AdminPromotionView>('PATCH', `${PROMOTIONS_PATH}/${promotion.id}`, {
          body: patch,
        }),
      );
    }
    setBusy(false);
    if (!result.ok) {
      setFailure(result);
      const next: Partial<Record<FieldKey, string>> = {};
      const map: Record<string, FieldKey> = {
        name: 'name',
        value: 'value',
        minOrderMinor: 'minOrder',
        startsAt: 'startsAt',
        endsAt: 'endsAt',
        usageLimitTotal: 'limitTotal',
        usageLimitPerCustomer: 'limitPerCustomer',
      };
      for (const field of Object.keys(result.fields)) {
        const key = map[field];
        if (key) next[key] = t('errors.serverField');
      }
      setErrors(next);
      return;
    }
    setErrors({});
    setSaved(true);
    onSaved(result.data);
  }

  const field = (
    key: FieldKey,
    label: string,
    control: (props: {
      id: string;
      'aria-invalid': true | undefined;
      'aria-describedby': string | undefined;
    }) => ReactNode,
    hint?: string,
  ) => {
    const id = `${uid}-${key}`;
    const message = errors[key];
    const describedBy = [hint ? `${id}-hint` : null, message ? `${id}-error` : null]
      .filter(Boolean)
      .join(' ');
    return (
      <div className={styles.field}>
        <label className={styles.label} htmlFor={id}>
          {label}
        </label>
        {control({
          id,
          'aria-invalid': message ? true : undefined,
          'aria-describedby': describedBy || undefined,
        })}
        {hint && (
          <span id={`${id}-hint`} className={styles.hint}>
            {hint}
          </span>
        )}
        {message && (
          <p id={`${id}-error`} role="alert" className={styles.error}>
            {message}
          </p>
        )}
      </div>
    );
  };

  const valueUnit = draft.type === 'percent' ? t('unitPercent') : t('unitManat');

  return (
    <form className={local.form} onSubmit={submit} noValidate aria-label={t('formLabel')}>
      {restricted && status === 'active' && (
        <p role="status" className={styles.notice}>
          {t('activeRestricted')}
        </p>
      )}
      {status === 'archived' && (
        <p role="status" className={styles.notice}>
          {t('archivedReadOnly')}
        </p>
      )}

      {field('name', t('fieldName'), (props) => (
        <input
          {...props}
          className={styles.input}
          value={draft.name}
          maxLength={120}
          autoComplete="off"
          disabled={locked}
          onChange={(e) => set({ name: e.target.value })}
        />
      ))}

      <fieldset className={styles.fieldset} disabled={locked || restricted}>
        <legend className={styles.legend}>{t('sectionDiscount')}</legend>
        <div className={styles.fieldPair}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={`${uid}-type`}>
              {t('fieldType')}
            </label>
            <select
              id={`${uid}-type`}
              className={styles.select}
              value={draft.type}
              onChange={(e) =>
                set({
                  type: TYPES.find((v) => v === e.target.value) ?? 'percent',
                  value: '',
                })
              }
            >
              {TYPES.map((v) => (
                <option key={v} value={v}>
                  {t(`type.${v}`)}
                </option>
              ))}
            </select>
          </div>
          {draft.type !== 'free_delivery' && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor={`${uid}-scope`}>
                {t('fieldScope')}
              </label>
              <select
                id={`${uid}-scope`}
                className={styles.select}
                value={draft.scope}
                onChange={(e) =>
                  set({ scope: SCOPES.find((v) => v === e.target.value) ?? 'order' })
                }
              >
                {SCOPES.map((v) => (
                  <option key={v} value={v}>
                    {t(`scope.${v}`)}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {draft.type !== 'free_delivery' && (
          <div className={styles.fieldPair}>
            {field(
              'value',
              `${t('fieldValue')} (${valueUnit})`,
              (props) => (
                <input
                  {...props}
                  className={styles.input}
                  inputMode="decimal"
                  autoComplete="off"
                  value={draft.value}
                  onChange={(e) => set({ value: e.target.value })}
                />
              ),
              draft.scope === 'product' ? t('productScopeHint') : undefined,
            )}
            {field('minOrder', `${t('fieldMinOrder')} (${t('unitManat')})`, (props) => (
              <input
                {...props}
                className={styles.input}
                inputMode="decimal"
                autoComplete="off"
                value={draft.minOrder}
                onChange={(e) => set({ minOrder: e.target.value })}
              />
            ))}
          </div>
        )}
        {draft.type === 'free_delivery' &&
          field('minOrder', `${t('fieldMinOrder')} (${t('unitManat')})`, (props) => (
            <input
              {...props}
              className={styles.input}
              inputMode="decimal"
              autoComplete="off"
              value={draft.minOrder}
              onChange={(e) => set({ minOrder: e.target.value })}
            />
          ))}
        <label className={styles.checkRow}>
          <input
            type="checkbox"
            checked={draft.isAutomatic}
            onChange={(e) => set({ isAutomatic: e.target.checked })}
          />
          <span>{t('fieldAutomatic')}</span>
        </label>
        <p className={local.muted}>{draft.isAutomatic ? t('automaticHint') : t('couponHint')}</p>
      </fieldset>

      <fieldset className={styles.fieldset} disabled={locked}>
        <legend className={styles.legend}>{t('sectionWindow')}</legend>
        <div className={styles.fieldPair}>
          {field(
            'startsAt',
            t('fieldStartsAt'),
            (props) => (
              <input
                {...props}
                type="datetime-local"
                className={styles.input}
                value={draft.startsAt}
                disabled={locked || restricted}
                onChange={(e) => set({ startsAt: e.target.value })}
              />
            ),
            t('bakuHint'),
          )}
          {field('endsAt', t('fieldEndsAt'), (props) => (
            <input
              {...props}
              type="datetime-local"
              className={styles.input}
              value={draft.endsAt}
              onChange={(e) => set({ endsAt: e.target.value })}
            />
          ))}
        </div>
      </fieldset>

      <fieldset className={styles.fieldset} disabled={locked}>
        <legend className={styles.legend}>{t('sectionLimits')}</legend>
        <p className={local.muted}>{t('limitHint')}</p>
        <div className={styles.fieldPair}>
          {field('limitTotal', t('fieldLimitTotal'), (props) => (
            <input
              {...props}
              className={styles.input}
              inputMode="numeric"
              autoComplete="off"
              value={draft.limitTotal}
              onChange={(e) => set({ limitTotal: e.target.value })}
            />
          ))}
          {field('limitPerCustomer', t('fieldLimitPerCustomer'), (props) => (
            <input
              {...props}
              className={styles.input}
              inputMode="numeric"
              autoComplete="off"
              value={draft.limitPerCustomer}
              onChange={(e) => set({ limitPerCustomer: e.target.value })}
            />
          ))}
        </div>
      </fieldset>

      {failure && (
        <p role="alert" className={styles.error}>
          {failure.slug === 'validation' || failure.status === 422 ? (
            t('errors.invalid')
          ) : failure.slug === 'conflict' || failure.slug === 'invalid-state-transition' ? (
            t('errors.state')
          ) : (
            <FailureText failure={failure} />
          )}
        </p>
      )}
      {saved && (
        <p role="status" className={styles.notice}>
          {t('saved')}
        </p>
      )}
      {!locked && (
        <div className={styles.actions}>
          <button
            type="submit"
            className={`${styles.button} ${styles.primary}`}
            aria-disabled={busy}
          >
            {busy ? t('saving') : promotion === null ? t('createSubmit') : t('save')}
          </button>
        </div>
      )}
    </form>
  );
}
