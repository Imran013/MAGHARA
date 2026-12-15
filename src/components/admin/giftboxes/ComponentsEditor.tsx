'use client';
import { useTranslations } from 'next-intl';
import { Fragment, useRef, useState } from 'react';
import { MAX_GIFT_BOX_COMPONENTS } from '@/lib/giftboxes/contract';
import { ComponentPicker } from './ComponentPicker';
import {
  QUANTITY_MAX,
  parseQuantity,
  quantityKey,
  type BoxErrors,
  type ComponentDraft,
} from './giftbox-form';
import styles from '../Admin.module.css';
import own from './GiftBoxes.module.css';

const STATUS_KEY = {
  draft: 'statusDraft',
  published: 'statusPublished',
  archived: 'statusArchived',
} as const;

/**
 * Section "Tərkib": the variants inside the box with their quantity. Capacity against the packaging
 * slots is shown as information only; the API does not enforce it.
 */
export function ComponentsEditor({
  components,
  capacity,
  disabled,
  errors,
  errorText,
  onChange,
}: {
  components: readonly ComponentDraft[];
  /** Slots of the chosen packaging; null when none is chosen. */
  capacity: number | null;
  disabled: boolean;
  errors: BoxErrors;
  errorText: (key: string) => string | undefined;
  onChange: (next: ComponentDraft[]) => void;
}) {
  const t = useTranslations('admin.catalog.giftBoxes');
  const p = useTranslations('admin.catalog.products');
  const [picking, setPicking] = useState(false);
  const [announce, setAnnounce] = useState('');
  const addButton = useRef<HTMLButtonElement>(null);

  const used = components.reduce((sum, c) => sum + (parseQuantity(c.quantity) ?? 0), 0);
  const over = capacity !== null && used > capacity;
  const taken = new Set(components.map((c) => c.variantId));
  const full = components.length >= MAX_GIFT_BOX_COMPONENTS;
  const setQuantity = (id: string, quantity: string) =>
    onChange(components.map((c) => (c.variantId === id ? { ...c, quantity } : c)));

  function remove(index: number) {
    const removed = components[index];
    if (!removed) return;
    onChange(components.filter((_, i) => i !== index));
    setAnnounce(t('componentRemoved', { name: removed.name }));
    // The row is gone: focus returns to the control that adds the next one.
    addButton.current?.focus();
  }

  const listError = errorText('components');

  return (
    <>
      {components.length === 0 ? (
        <p className={styles.hint}>{t('componentsEmpty')}</p>
      ) : (
        <div className={`${styles.scroll}`} role="region" aria-label={t('componentsTable')}>
          <table className={`${styles.table} ${styles.stackTable} ${own.table}`}>
            <caption className={styles.srOnly}>{t('componentsTable')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('colProduct')}</th>
                <th scope="col">{t('colSku')}</th>
                <th scope="col" className={styles.numeric}>
                  {t('colAvailable')}
                </th>
                <th scope="col">{t('colQuantity')}</th>
                {!disabled && <th scope="col">{t('colActions')}</th>}
              </tr>
            </thead>
            <tbody>
              {components.map((c, index) => {
                const qtyError = errorText(quantityKey(c.variantId));
                const status = STATUS_KEY[c.productStatus as keyof typeof STATUS_KEY];
                return (
                  <Fragment key={c.variantId}>
                    <tr>
                      <th scope="row" data-label={t('colProduct')} className={styles.cellName}>
                        {c.name}
                        {c.productStatus !== 'published' && status && (
                          <span className={`${styles.badge} ${own.statusBadge}`}>{p(status)}</span>
                        )}
                      </th>
                      <td data-label={t('colSku')} className={`${styles.mono} ${styles.nowrap}`}>
                        {c.sku}
                      </td>
                      <td data-label={t('colAvailable')} className={styles.numeric}>
                        {c.available ?? '-'}
                      </td>
                      <td data-label={t('colQuantity')}>
                        <input
                          id={`box-qty-${c.variantId}`}
                          type="text"
                          inputMode="numeric"
                          className={`${styles.input} ${own.qty}`}
                          value={c.quantity}
                          disabled={disabled}
                          maxLength={3}
                          aria-label={t('quantityFor', { name: c.name })}
                          aria-invalid={errors[quantityKey(c.variantId)] ? true : undefined}
                          aria-describedby={qtyError ? `box-qty-${c.variantId}-error` : undefined}
                          onChange={(ev) => setQuantity(c.variantId, ev.target.value)}
                        />
                      </td>
                      {!disabled && (
                        <td data-label={t('colActions')}>
                          <button
                            type="button"
                            className={styles.rowButton}
                            aria-label={`${t('removeComponent')}: ${c.name}`}
                            onClick={() => remove(index)}
                          >
                            {t('removeComponent')}
                          </button>
                        </td>
                      )}
                    </tr>
                    {qtyError && (
                      <tr className={own.errorRow}>
                        <td colSpan={disabled ? 4 : 5}>
                          <span id={`box-qty-${c.variantId}-error`} className={styles.error}>
                            {qtyError}
                          </span>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {listError && (
        <p role="alert" className={styles.error}>
          {listError}
        </p>
      )}
      <p className={over ? styles.error : styles.hint} id="box-capacity">
        {capacity === null
          ? t('capacityNoPackaging', { used })
          : over
            ? t('capacityOver', { used, capacity })
            : t('capacityLine', { used, capacity })}
      </p>
      <p role="status" className={styles.srOnly}>
        {announce}
      </p>

      {!disabled && (
        <div className={styles.actions}>
          <button
            ref={addButton}
            type="button"
            className={styles.button}
            onClick={() => setPicking(true)}
          >
            {t('addComponents')}
          </button>
          <span className={styles.hint}>
            {t('componentsLimit', { count: components.length, max: MAX_GIFT_BOX_COMPONENTS })}{' '}
            {t('quantityHint', { max: QUANTITY_MAX })}
          </span>
        </div>
      )}

      <ComponentPicker
        open={picking}
        taken={taken}
        full={full}
        onAdd={(c) => onChange([...components, c])}
        onClose={() => {
          setPicking(false);
          setTimeout(() => addButton.current?.focus(), 0);
        }}
      />
    </>
  );
}
