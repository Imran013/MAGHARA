'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { BuilderPackaging } from '@/contracts/box-builder';
import { imageUrl } from '@/lib/box-builder-ui/format';
import type { BuilderCtx } from './ctx';
import { CheckIcon, ErrorLine } from './parts';
import styles from './BoxBuilder.module.css';

export type PackagingLoad =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: readonly BuilderPackaging[] };

const LAST_UNITS = 3;

export function PackagingStep({
  ctx,
  load,
  onRetry,
}: {
  ctx: BuilderCtx;
  load: PackagingLoad;
  onRetry: () => void;
}) {
  const t = useTranslations('builder');
  const { draft, locale } = ctx;
  const own = ctx.errors.filter((e) => e.spec?.location === 'packaging');

  if (load.status === 'loading') {
    return (
      <div aria-busy="true">
        <p className={styles.status} role="status">
          {t('packaging.loading')}
        </p>
        <ul className={styles.tiles} aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className={`${styles.tile} ${styles.skeleton}`} />
          ))}
        </ul>
      </div>
    );
  }
  if (load.status === 'error') {
    return (
      <div className={styles.alert} role="alert" tabIndex={-1}>
        <p>
          <span className={styles.alertHead}>{t('packaging.error')}</span>
        </p>
        <button type="button" className={styles.secondary} onClick={onRetry}>
          {t('retry')}
        </button>
      </div>
    );
  }
  if (load.items.length === 0) {
    return (
      <div className={styles.empty}>
        <p>{t('packaging.emptyTitle')}</p>
        <Link className={styles.secondary} href={ctx.boxesHref} prefetch={false}>
          {t('packaging.emptyAction')}
        </Link>
      </div>
    );
  }
  // Unavailable boxes last; the API order is kept inside each group.
  const ordered = [
    ...load.items.filter((p) => p.available),
    ...load.items.filter((p) => !p.available),
  ];
  return (
    <fieldset className={styles.fieldset} aria-describedby={own.length ? 'bb-pk-err' : undefined}>
      <legend className={styles.vh}>{t('packaging.legend')}</legend>
      {own.map((e, i) => (
        <ErrorLine key={i} id={i === 0 ? 'bb-pk-err' : `bb-pk-err-${i}`}>
          {ctx.errorText(e)}
        </ErrorLine>
      ))}
      <ul className={styles.tiles}>
        {ordered.map((p) => {
          const checked = draft.packagingId === p.id;
          const src = imageUrl(p.image, 320);
          const foreign = p.contentLocale !== locale;
          const descId = `bb-pk-${p.id}`;
          return (
            <li key={p.id} className={styles.tile} data-checked={checked} data-off={!p.available}>
              <label className={styles.tileLabel}>
                <input
                  className={styles.radio}
                  type="radio"
                  name="packaging"
                  value={p.id}
                  checked={checked}
                  disabled={!p.available}
                  aria-describedby={descId}
                  onChange={() => ctx.dispatch({ type: 'packaging', id: p.id })}
                />
                <span className={styles.tileWin}>
                  {src ? (
                    <picture>
                      <img src={src} alt="" width={320} height={400} loading="lazy" />
                    </picture>
                  ) : null}
                  {checked ? (
                    <span className={styles.tick}>
                      <CheckIcon />
                      <span className={styles.vh}>{t('packaging.selected')}</span>
                    </span>
                  ) : null}
                </span>
                <span className={styles.tileName} {...(foreign ? { lang: p.contentLocale } : {})}>
                  {p.name}
                </span>
                <span id={descId} className={styles.tileMeta}>
                  <span>{t('packaging.slots', { n: p.capacitySlots })}</span>
                  <span className={styles.tilePrice}>{ctx.fmt(p.price.amountMinor)}</span>
                  {p.description ? (
                    <span
                      className={styles.tileDesc}
                      {...(foreign ? { lang: p.contentLocale } : {})}
                    >
                      {p.description}
                    </span>
                  ) : null}
                  {!p.available ? (
                    <>
                      <span className={styles.chip}>{t('packaging.outOfStock')}</span>
                      <span className={styles.tileDesc}>{t('packaging.unavailableReason')}</span>
                    </>
                  ) : p.availableUnits <= LAST_UNITS ? (
                    <span className={styles.chip}>
                      {t('packaging.lastUnits', { n: p.availableUnits })}
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
