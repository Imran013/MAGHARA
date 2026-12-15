'use client';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import type { ProductDto } from '@/contracts/catalog-products';
import { ErrorState, LoadingRows } from '../admin-states';
import { AdminDialog } from '../AdminDialog';
import { cleanSearch } from '../admin-query';
import { useAdminQuery } from '../use-admin-query';
import { formatMinor } from '../catalog/money';
import { PRODUCTS_PATH, type ProductsPage } from '../catalog/products-api';
import type { ComponentDraft } from './giftbox-form';
import styles from '../Admin.module.css';
import own from './GiftBoxes.module.css';

const STATUS_KEY = {
  draft: 'statusDraft',
  published: 'statusPublished',
  archived: 'statusArchived',
} as const;

function searchPath(q: string): string {
  const search = new URLSearchParams({ kind: 'standard', status: 'published', limit: '20' });
  if (q !== '') search.set('q', q);
  return `${PRODUCTS_PATH}?${search.toString()}`;
}

/** Search standard products by name or SKU, open one and add any of its active variants. */
export function ComponentPicker({
  open,
  taken,
  full,
  onAdd,
  onClose,
}: {
  open: boolean;
  /** Variant ids already in the box. */
  taken: ReadonlySet<string>;
  /** The box already holds the maximum number of components. */
  full: boolean;
  onAdd: (component: ComponentDraft) => void;
  onClose: () => void;
}) {
  const t = useTranslations('admin.catalog.giftBoxes');
  const p = useTranslations('admin.catalog.products');
  const [text, setText] = useState('');
  const [applied, setApplied] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setApplied(cleanSearch(text)), 300);
    return () => window.clearTimeout(timer);
  }, [text]);

  const list = useAdminQuery<ProductsPage>(open ? searchPath(applied) : null);
  const detail = useAdminQuery<ProductDto>(open && openId ? `${PRODUCTS_PATH}/${openId}` : null);

  function add(product: ProductDto, variantId: string) {
    const variant = product.variants.find((v) => v.id === variantId);
    if (!variant) return;
    const name = product.translations.az?.name ?? product.translations.en?.name ?? variant.sku;
    onAdd({
      variantId,
      quantity: '1',
      sku: variant.sku,
      name,
      productStatus: product.status,
      available: variant.inventory?.available ?? null,
    });
    setAnnounce(t('componentAdded', { name }));
  }

  const items = list.result?.ok ? list.result.data.items : null;
  const product = detail.result?.ok && detail.result.data.id === openId ? detail.result.data : null;

  return (
    <AdminDialog open={open} title={t('pickerTitle')} onClose={onClose} onCancelRequest={onClose}>
      <div className={styles.dialogBody}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="box-picker-search">
            {t('pickerSearch')}
          </label>
          <input
            id="box-picker-search"
            data-autofocus
            type="search"
            className={styles.input}
            value={text}
            maxLength={100}
            autoComplete="off"
            onChange={(ev) => setText(ev.target.value)}
          />
        </div>
        {full && <p className={styles.hint}>{t('componentsFull')}</p>}
        <p role="status" className={styles.srOnly}>
          {announce}
        </p>

        {list.result === null && <LoadingRows rows={3} />}
        {list.result && !list.result.ok && (
          <ErrorState failure={list.result} onRetry={list.reload} />
        )}
        {items && items.length === 0 && <p className={styles.hint}>{t('pickerEmpty')}</p>}
        {items && items.length > 0 && (
          <ul className={own.pickerList} aria-label={t('pickerResults')}>
            {items.map((item) => {
              const expanded = openId === item.id;
              return (
                <li key={item.id} className={own.pickerItem}>
                  <button
                    type="button"
                    className={own.pickerProduct}
                    aria-expanded={expanded}
                    aria-controls={`box-picker-${item.id}`}
                    onClick={() => setOpenId(expanded ? null : item.id)}
                  >
                    <span className={own.pickerName}>{item.name ?? p('unnamed')}</span>
                    <span className={styles.badge}>{p(STATUS_KEY[item.status])}</span>
                  </button>
                  {expanded && (
                    <div id={`box-picker-${item.id}`} className={own.variantList}>
                      {detail.result && !detail.result.ok ? (
                        <ErrorState failure={detail.result} onRetry={detail.reload} />
                      ) : product ? (
                        <VariantRows
                          product={product}
                          taken={taken}
                          full={full}
                          onAdd={(id) => add(product, id)}
                        />
                      ) : (
                        <LoadingRows rows={2} />
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className={styles.dialogActions}>
          <button type="button" className={`${styles.button} ${styles.primary}`} onClick={onClose}>
            {t('pickerDone')}
          </button>
        </div>
      </div>
    </AdminDialog>
  );
}

function VariantRows({
  product,
  taken,
  full,
  onAdd,
}: {
  product: ProductDto;
  taken: ReadonlySet<string>;
  full: boolean;
  onAdd: (variantId: string) => void;
}) {
  const t = useTranslations('admin.catalog.giftBoxes');
  const variants = product.variants.filter((v) => v.status === 'active');
  if (variants.length === 0) return <p className={styles.hint}>{t('noActiveVariants')}</p>;
  return (
    <ul className={own.variantRows}>
      {variants.map((v) => {
        const added = taken.has(v.id);
        return (
          <li key={v.id} className={own.variantRow}>
            <span className={`${styles.mono} ${styles.nowrap}`}>{v.sku}</span>
            <span className={styles.hint}>
              {formatMinor(v.priceMinor)}
              {v.inventory ? ` · ${t('availableShort', { count: v.inventory.available })}` : ''}
            </span>
            <button
              type="button"
              className={styles.rowButton}
              disabled={added || full}
              aria-label={`${added ? t('alreadyAdded') : t('addComponent')}: ${v.sku}`}
              onClick={() => onAdd(v.id)}
            >
              {added ? t('alreadyAdded') : t('addComponent')}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
