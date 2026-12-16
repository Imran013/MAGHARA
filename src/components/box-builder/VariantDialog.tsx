'use client';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { PublicProductDetail, PublicProductItem } from '@/contracts/catalog-public';
import { loadProductDetail } from '@/lib/box-builder-ui/api';
import { imageUrl } from '@/lib/box-builder-ui/format';
import type { BuilderCtx } from './ctx';
import { QuantityStepper } from './parts';
import styles from './BoxBuilder.module.css';

/** Native dialog: pick a variant and a quantity for a multi-variant product. */
export function VariantDialog({
  ctx,
  product,
  onClose,
}: {
  ctx: BuilderCtx;
  product: PublicProductItem;
  onClose: () => void;
}) {
  const t = useTranslations('builder');
  const ref = useRef<HTMLDialogElement>(null);
  const [detail, setDetail] = useState<PublicProductDetail | 'loading' | 'error'>('loading');
  const [variantId, setVariantId] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const dlg = ref.current;
    if (dlg && !dlg.open) dlg.showModal();
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    loadProductDetail(ctx.locale, product.slug, ctrl.signal).then(
      (d) => {
        setDetail(d);
        setVariantId(d.variants.find((v) => v.inStock && v.available > 0)?.id ?? null);
      },
      () => {
        if (!ctrl.signal.aborted) setDetail('error');
      },
    );
    return () => ctrl.abort();
  }, [ctx.locale, product.slug, attempt]);

  const remaining = ctx.capacity - ctx.used;
  const variants = typeof detail === 'object' ? detail.variants : [];
  const chosen = variants.find((v) => v.id === variantId) ?? null;
  const max = chosen ? Math.max(1, Math.min(chosen.available, remaining)) : 1;
  const full = remaining <= 0;
  const labelOf = (v: (typeof variants)[number]) =>
    v.options.map((o) => o.option.label).join(' / ') || v.sku;

  const add = () => {
    if (!chosen || typeof detail !== 'object' || full) return;
    const quantity = Math.min(qty, max);
    ctx.dispatch({
      type: 'add',
      line: {
        variantId: chosen.id,
        quantity,
        name: product.name,
        variantLabel: labelOf(chosen),
        image: imageUrl(product.image, 160),
        lang: product.contentLocale,
      },
    });
    ctx.announce(
      t('items.added', { name: product.name, used: ctx.used + quantity, capacity: ctx.capacity }),
    );
    ref.current?.close();
  };

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="bb-variant-title"
      onClose={onClose}
      onCancel={onClose}
    >
      <div className={styles.dialogBody}>
        <h2 id="bb-variant-title" className={styles.dialogTitle}>
          {product.name}
        </h2>
        {detail === 'loading' ? (
          <p role="status" className={styles.muted}>
            {t('items.variantsLoading')}
          </p>
        ) : detail === 'error' ? (
          <div role="alert" className={styles.alertInline}>
            <p>{t('items.variantsError')}</p>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => {
                setDetail('loading');
                setAttempt((a) => a + 1);
              }}
            >
              {t('retry')}
            </button>
          </div>
        ) : (
          <fieldset className={styles.fieldset}>
            <legend className={styles.h3}>{t('items.variantLegend')}</legend>
            <ul className={styles.variantList}>
              {detail.variants.map((v) => {
                const off = !v.inStock || v.available <= 0;
                return (
                  <li key={v.id}>
                    <label className={styles.variantRow} data-off={off}>
                      <input
                        type="radio"
                        name="variant"
                        value={v.id}
                        checked={variantId === v.id}
                        disabled={off}
                        onChange={() => {
                          setVariantId(v.id);
                          setQty(1);
                        }}
                      />
                      <span className={styles.variantText}>
                        <span>{labelOf(v)}</span>
                        <span className={styles.muted}>
                          {off ? t('items.noStock') : t('items.stockNote', { n: v.available })}
                        </span>
                      </span>
                      <span className={styles.tilePrice}>{ctx.fmt(v.price.amountMinor)}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
        {chosen ? (
          <QuantityStepper
            name={product.name}
            value={Math.min(qty, max)}
            max={max}
            onChange={setQty}
          />
        ) : null}
        {full ? <p className={styles.muted}>{t('items.full')}</p> : null}
        <div className={styles.dialogActions}>
          <button type="button" className={styles.secondary} onClick={() => ref.current?.close()}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className={styles.primary}
            aria-disabled={!chosen || full}
            onClick={add}
          >
            {t('items.add')}
          </button>
        </div>
      </div>
    </dialog>
  );
}
