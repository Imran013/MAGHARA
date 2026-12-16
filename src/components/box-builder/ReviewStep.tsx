'use client';
import { useRef } from 'react';
import { useTranslations } from 'next-intl';
import { imageUrl } from '@/lib/box-builder-ui/format';
import type { BuilderCtx } from './ctx';
import { SelectedList } from './SelectedList';
import { Thumb } from './parts';
import styles from './BoxBuilder.module.css';

export function ReviewStep({ ctx, priceRows }: { ctx: BuilderCtx; priceRows: React.ReactNode }) {
  const t = useTranslations('builder');
  const note = useRef<HTMLParagraphElement>(null);
  const { packaging, draft } = ctx;
  const stale = ctx.errors.length > 0;
  const nameLang =
    packaging && packaging.contentLocale !== ctx.locale ? packaging.contentLocale : null;

  return (
    <div className={styles.review}>
      {stale ? (
        <div className={styles.warning} role="alert">
          <p className={styles.alertHead}>{t('review.changed')}</p>
          <ul>
            {ctx.errors.map((e, i) => (
              <li key={i}>{ctx.errorText(e)}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <section className={styles.block} aria-labelledby="bb-rv-pk">
        <div className={styles.blockHead}>
          <h3 id="bb-rv-pk" className={styles.h3}>
            {t('review.packaging')}
          </h3>
          <button
            type="button"
            className={styles.linkBtn}
            aria-label={t('review.changeNamed', { name: t('review.packaging') })}
            onClick={() => ctx.goToStep(1)}
          >
            {t('review.change')}
          </button>
        </div>
        {packaging ? (
          <div className={styles.reviewPk}>
            <Thumb src={imageUrl(packaging.image, 160)} />
            <div>
              <p className={styles.lineName} {...(nameLang ? { lang: nameLang } : {})}>
                {packaging.name}
              </p>
              <p className={styles.muted}>
                {t('capacity.slots', { used: ctx.used, capacity: ctx.capacity })}
              </p>
            </div>
          </div>
        ) : null}
      </section>

      <section className={styles.block} aria-labelledby="bb-rv-it">
        <div className={styles.blockHead}>
          <h3 id="bb-rv-it" className={styles.h3}>
            {t('review.items')}
          </h3>
          <button
            type="button"
            className={styles.linkBtn}
            aria-label={t('review.changeNamed', { name: t('review.items') })}
            onClick={() => ctx.goToStep(2)}
          >
            {t('review.change')}
          </button>
        </div>
        <SelectedList ctx={ctx} readOnly />
      </section>

      <section className={styles.block} aria-labelledby="bb-rv-msg">
        <div className={styles.blockHead}>
          <h3 id="bb-rv-msg" className={styles.h3}>
            {t('review.message')}
          </h3>
          <button
            type="button"
            className={styles.linkBtn}
            aria-label={t('review.changeNamed', { name: t('review.message') })}
            onClick={() => ctx.goToStep(3)}
          >
            {t('review.change')}
          </button>
        </div>
        {draft.giftMessage.trim() === '' ? (
          <p className={styles.muted}>{t('review.noMessage')}</p>
        ) : (
          <blockquote className={styles.quote}>{`“${draft.giftMessage}”`}</blockquote>
        )}
      </section>

      <section className={styles.block} aria-labelledby="bb-rv-pr">
        <h3 id="bb-rv-pr" className={styles.h3}>
          {t('review.price')}
        </h3>
        {priceRows}
      </section>

      <div className={styles.finalAction}>
        <button
          type="button"
          className={styles.primary}
          aria-disabled="true"
          aria-describedby="bb-cart-soon"
          onClick={() => note.current?.focus()}
        >
          {t('review.addToCart')}
        </button>
        <p id="bb-cart-soon" ref={note} tabIndex={-1} className={styles.cartSoon}>
          {t('review.cartSoon')}
        </p>
      </div>
    </div>
  );
}
