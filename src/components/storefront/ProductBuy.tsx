'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { AddToCart } from '@/components/cart/AddToCart';
import type { VariantView } from '@/lib/storefront/product-model';
import styles from './ProductView.module.css';

/** Price, stock and variant choice. Price and stock share one `aria-live` block of fixed height. */
export function ProductBuy({
  variants,
  initialId,
  legend,
  showVariants,
}: {
  variants: readonly VariantView[];
  initialId: string;
  legend: string | null;
  showVariants: boolean;
}) {
  const t = useTranslations('product');
  const [id, setId] = useState(initialId);
  const v = variants.find((x) => x.id === id) ?? variants[0];
  if (!v) return null;
  return (
    <div className={styles.buy}>
      <div className={styles.live} aria-live="polite" aria-atomic="true">
        <p className={styles.price}>
          {v.discounted ? (
            <>
              <span>
                <span className={styles.vh}>{`${t('nowPrice')}: `}</span>
                {v.discounted}
              </span>
              <s>
                <span className={styles.vh}>{`${t('wasPrice')}: `}</span>
                {v.price}
              </s>
              <span className={styles.sale}>{v.promotionLabel ?? t('sale')}</span>
            </>
          ) : (
            <>
              <span>{v.price}</span>
              {v.compareAt ? (
                <>
                  <s>
                    <span className={styles.vh}>{`${t('wasPrice')}: `}</span>
                    {v.compareAt}
                  </s>
                  <span className={styles.sale}>{t('sale')}</span>
                </>
              ) : null}
            </>
          )}
        </p>
        <p className={styles.stock} data-out={!v.available}>
          <span className={styles.dot} aria-hidden="true" />
          {v.available ? t('inStock') : t('outOfStock')}
        </p>
      </div>
      {showVariants ? (
        <fieldset className={styles.variants}>
          <legend>{legend ?? t('variant')}</legend>
          <div className={styles.options}>
            {variants.map((o) => (
              <label key={o.id} className={styles.option} data-out={!o.available}>
                <input
                  type="radio"
                  name="variant"
                  value={o.id}
                  checked={o.id === id}
                  onChange={() => setId(o.id)}
                />
                <span>
                  {o.label}
                  {!o.available ? <small>{t('outOfStock')}</small> : null}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <AddToCart variantId={v.id} available={v.available} />
    </div>
  );
}
