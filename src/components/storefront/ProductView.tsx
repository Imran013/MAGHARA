import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { ProductModel } from '@/lib/storefront/product-model';
import { ProductBuy } from './ProductBuy';
import { ProductGallery } from './ProductGallery';
import styles from './ProductView.module.css';

function Breadcrumbs({ crumbs, name }: { crumbs: ProductModel['crumbs']; name: string }) {
  const t = useTranslations('listing');
  return (
    <nav className={styles.crumbs} aria-label={t('breadcrumb')}>
      <ol>
        {crumbs.map((c) => (
          <li key={c.href}>
            <Link href={c.href} prefetch={false}>
              {c.name}
            </Link>
          </li>
        ))}
        <li>
          <span aria-current="page">{name}</span>
        </li>
      </ol>
    </nav>
  );
}

export function ProductView({ model }: { model: ProductModel }) {
  const t = useTranslations('product');
  const hasText = model.paragraphs.length > 0;
  return (
    <div className={styles.wrap}>
      <Breadcrumbs crumbs={model.crumbs} name={model.name} />
      <div className={styles.layout}>
        <ProductGallery images={model.images} name={model.name} />
        <div className={styles.panel}>
          {model.brand ? <p className={styles.brand}>{model.brand}</p> : null}
          <h1 className={styles.title}>{model.name}</h1>
          {model.ageRestricted ? <p className={styles.age}>{t('age')}</p> : null}
          <ProductBuy
            variants={model.variants}
            initialId={model.initialVariantId}
            legend={model.variantLegend}
            showVariants={model.showVariants}
          />
        </div>
      </div>
      {hasText || model.specs.length > 0 ? (
        <div className={styles.info}>
          {hasText ? (
            <details className={styles.disclosure} open>
              <summary>
                <h2>{t('description')}</h2>
              </summary>
              <div className={styles.prose}>
                {model.paragraphs.map((p) => (
                  <p key={p}>{p}</p>
                ))}
              </div>
            </details>
          ) : null}
          {model.specs.length > 0 ? (
            <details className={styles.disclosure} open>
              <summary>
                <h2>{t('specs')}</h2>
              </summary>
              <dl className={styles.specs}>
                {model.specs.map((s) => (
                  <div key={s.name}>
                    <dt>{s.name}</dt>
                    <dd>{s.value}</dd>
                  </div>
                ))}
              </dl>
            </details>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ProductSkeleton() {
  const t = useTranslations('product');
  return (
    <div className={styles.wrap} aria-busy="true">
      <p className={styles.vh} role="status">
        {t('loading')}
      </p>
      <div className={styles.layout}>
        <div className={styles.skGallery} aria-hidden="true" />
        <div className={styles.panel} aria-hidden="true">
          <div className={styles.skLine} />
          <div className={styles.skLine} />
        </div>
      </div>
    </div>
  );
}
