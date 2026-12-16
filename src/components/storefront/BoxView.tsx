import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { BoxModel } from '@/lib/storefront/boxes';
import type { GalleryImage } from '@/lib/storefront/product-model';
import { AddToCart } from '@/components/cart/AddToCart';
import { ProductGallery } from './ProductGallery';
import product from './ProductView.module.css';
import styles from './BoxView.module.css';

function Thumb({ image }: { image: GalleryImage | null }) {
  if (!image) return <span className={styles.thumb} aria-hidden="true" />;
  return (
    <span className={styles.thumb} aria-hidden="true">
      <picture>
        {image.sources.map((s) => (
          <source key={s.type} type={s.type} srcSet={s.srcSet} sizes="4rem" />
        ))}
        <img src={image.src} alt="" width={64} height={80} loading="lazy" decoding="async" />
      </picture>
    </span>
  );
}

export function BoxView({ model }: { model: BoxModel }) {
  const t = useTranslations('boxes');
  const p = useTranslations('product');
  const hasText = model.paragraphs.length > 0;
  return (
    <div className={product.wrap}>
      <nav className={product.crumbs} aria-label={useTranslations('listing')('breadcrumb')}>
        <ol>
          {model.crumbs.map((c) => (
            <li key={c.href}>
              <Link href={c.href} prefetch={false}>
                {c.name}
              </Link>
            </li>
          ))}
          <li>
            <span aria-current="page">{model.name}</span>
          </li>
        </ol>
      </nav>
      <div className={product.layout}>
        <ProductGallery images={model.images} name={model.name} />
        <div className={product.panel}>
          <p className={product.brand}>{t('kind')}</p>
          <h1 className={product.title}>{model.name}</h1>
          {model.ageRestricted ? <p className={product.age}>{p('age')}</p> : null}
          <div className={product.buy}>
            <div className={product.live}>
              <p className={product.price}>
                <span>{model.price}</span>
                {model.compareAt ? (
                  <>
                    <s>
                      <span className={product.vh}>{`${p('wasPrice')}: `}</span>
                      {model.compareAt}
                    </s>
                    <span className={product.sale}>{p('sale')}</span>
                  </>
                ) : null}
              </p>
              <p className={product.stock} data-out={!model.available}>
                <span className={product.dot} aria-hidden="true" />
                {model.available ? p('inStock') : p('outOfStock')}
              </p>
              {model.reason ? <p className={styles.reason}>{t(`reason.${model.reason}`)}</p> : null}
              {model.lowUnits !== null ? (
                <p className={styles.reason}>{t('low', { count: model.lowUnits })}</p>
              ) : null}
            </div>
            {model.available && model.defaultVariantId ? (
              <AddToCart variantId={model.defaultVariantId} available={model.available} />
            ) : null}
          </div>
        </div>
      </div>
      <div className={styles.sections}>
        {model.components.length > 0 ? (
          <section aria-labelledby="box-contents" className={styles.section}>
            <h2 id="box-contents">{t('contents')}</h2>
            <ul className={styles.items}>
              {model.components.map((c) => (
                <li key={c.key} className={styles.item}>
                  <Thumb image={c.image} />
                  <span className={styles.itemText}>
                    <Link href={c.href} prefetch={false}>
                      {c.name}
                    </Link>
                    {!c.available ? <small className={styles.note}>{p('outOfStock')}</small> : null}
                  </span>
                  <span className={styles.qty}>
                    <span className={product.vh}>{`${t('quantity')}: `}</span>
                    {t('times', { count: c.quantity })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {model.packaging ? (
          <section aria-labelledby="box-packaging" className={styles.section}>
            <h2 id="box-packaging">{t('packaging')}</h2>
            <p className={styles.item}>
              <Thumb image={model.packaging.image} />
              <span className={styles.itemText}>{model.packaging.name}</span>
            </p>
          </section>
        ) : null}
        {hasText ? (
          <section aria-labelledby="box-description" className={styles.section}>
            <h2 id="box-description">{p('description')}</h2>
            <div className={product.prose}>
              {model.paragraphs.map((x) => (
                <p key={x}>{x}</p>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export function BoxSkeleton() {
  const t = useTranslations('boxes');
  return (
    <div className={product.wrap} aria-busy="true">
      <p className={product.vh} role="status">
        {t('loadingOne')}
      </p>
      <div className={product.layout}>
        <div className={product.skGallery} aria-hidden="true" />
        <div className={product.panel} aria-hidden="true">
          <div className={product.skLine} />
          <div className={product.skLine} />
        </div>
      </div>
    </div>
  );
}
