'use client';
import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { GalleryImage } from '@/lib/storefront/product-model';
import styles from './ProductView.module.css';

/**
 * One scroll-snap track for every width: swipe on touch, thumbnails (desktop) scroll it to a slide.
 * Native scrolling keeps keyboard access (the track is a focusable region) and costs no layout shift.
 */
export function ProductGallery({
  images,
  name,
}: {
  images: readonly GalleryImage[];
  name: string;
}) {
  const t = useTranslations('product');
  const track = useRef<HTMLUListElement>(null);
  const [index, setIndex] = useState(0);
  const many = images.length > 1;

  const onScroll = () => {
    const el = track.current;
    if (!el || el.clientWidth === 0) return;
    const next = Math.round(el.scrollLeft / el.clientWidth);
    if (next !== index) setIndex(next);
  };
  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: i * el.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
    setIndex(i);
  };

  return (
    <div className={many ? styles.gallery : `${styles.gallery} ${styles.single}`}>
      {many ? (
        <ul className={styles.thumbs} aria-label={t('thumbnails')}>
          {images.map((img, i) => (
            <li key={img.src}>
              <button
                type="button"
                className={styles.thumb}
                aria-label={t('showImage', { n: i + 1, total: images.length })}
                aria-current={i === index ? 'true' : undefined}
                onClick={() => go(i)}
              >
                <picture>
                  <img
                    src={img.src}
                    alt=""
                    width={64}
                    height={80}
                    loading="lazy"
                    decoding="async"
                  />
                </picture>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className={styles.stage}>
        <div className={styles.win}>
          {images.length === 0 ? (
            <div className={styles.none} role="img" aria-label={t('noImage', { name })}>
              <svg viewBox="0 0 80 100" aria-hidden="true" focusable="false">
                <polygon points="40,12 74,34 74,92 6,92 6,34" />
              </svg>
            </div>
          ) : (
            <ul
              ref={track}
              className={styles.track}
              onScroll={onScroll}
              tabIndex={many ? 0 : undefined}
              aria-label={many ? t('gallery') : undefined}
            >
              {images.map((img, i) => (
                <li key={img.src} className={styles.slide}>
                  <picture>
                    {img.sources.map((s) => (
                      <source
                        key={s.type}
                        type={s.type}
                        srcSet={s.srcSet}
                        sizes="(min-width: 64rem) 44rem, 100vw"
                      />
                    ))}
                    <img
                      src={img.src}
                      alt={img.alt}
                      width={img.width}
                      height={img.height}
                      loading={i === 0 ? 'eager' : 'lazy'}
                      fetchPriority={i === 0 ? 'high' : undefined}
                      decoding="async"
                    />
                  </picture>
                </li>
              ))}
            </ul>
          )}
        </div>
        {many ? (
          <p className={styles.counter} aria-live="polite">
            {t('counter', { n: index + 1, total: images.length })}
          </p>
        ) : null}
      </div>
    </div>
  );
}
