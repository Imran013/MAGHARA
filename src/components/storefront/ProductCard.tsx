import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { CardView } from '@/lib/storefront/cards';
import styles from './ProductCard.module.css';

/** One product: the whole card is the name link (stretched), image is a low-gable cave window. */
export function ProductCard({ card, priority }: { card: CardView; priority?: boolean }) {
  const t = useTranslations('listing');
  const img = card.image;
  return (
    <li className={styles.card} data-out={!card.inStock}>
      <div className={styles.win}>
        {img ? (
          <picture>
            {img.sources.map((s) => (
              <source
                key={s.type}
                type={s.type}
                srcSet={s.srcSet}
                sizes="(min-width: 80rem) 20rem, (min-width: 48rem) 30vw, 46vw"
              />
            ))}
            <img
              src={img.src}
              alt={img.alt}
              width={img.width}
              height={img.height}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
            />
          </picture>
        ) : (
          <span className={styles.none} aria-hidden="true" />
        )}
      </div>
      <div className={styles.meta}>
        {card.brand ? <p className={styles.brand}>{card.brand}</p> : null}
        <h3 className={styles.name}>
          <Link href={card.href} prefetch={false}>
            {card.name}
          </Link>
        </h3>
        <p className={styles.price}>
          {card.discounted ? (
            <>
              <span>
                <span className={styles.vh}>{`${t('nowPrice')}: `}</span>
                {card.discounted}
              </span>{' '}
              <s>
                <span className={styles.vh}>{`${t('wasPrice')}: `}</span>
                {card.price}
              </s>
            </>
          ) : (
            <>
              <span>{card.price}</span>
              {card.compareAt ? (
                <>
                  {' '}
                  <s>
                    <span className={styles.vh}>
                      {t('wasPrice')}
                      {': '}
                    </span>
                    {card.compareAt}
                  </s>
                </>
              ) : null}
            </>
          )}
        </p>
        <p className={styles.flags}>
          {card.discounted && card.promotionLabel ? (
            <span className={styles.sale}>{card.promotionLabel}</span>
          ) : card.onSale || card.discounted ? (
            <span className={styles.sale}>{t('sale')}</span>
          ) : null}
          {card.ageRestricted ? <span className={styles.age}>{t('age')}</span> : null}
          {!card.inStock ? <span className={styles.out}>{t('outOfStock')}</span> : null}
        </p>
      </div>
    </li>
  );
}
