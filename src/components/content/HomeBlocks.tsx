import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ProductCard } from '@/components/storefront/ProductCard';
import {
  blockConfigSchemas,
  blockContentSchemas,
  isSafeHref,
  type MdBlock,
  type PublicHomeBlock,
} from '@/contracts/content';
import type { Locale } from '@/contracts/locales';
import { loadCollectionCards, loadTiles } from '@/lib/storefront/content';
import { Markdown } from './Markdown';
import styles from './HomeBlocks.module.css';

const safe = (raw: string | null | undefined): string | null =>
  raw && isSafeHref(raw) ? raw : null;

function Cta({ to, label, ghost }: { to: string | null; label: string | null; ghost?: boolean }) {
  if (!to || !label) return null;
  const className = ghost ? styles.ghost : styles.primary;
  return to.startsWith('/') ? (
    <Link className={className} href={to}>
      {label}
    </Link>
  ) : (
    <a className={className} href={to} rel="noopener noreferrer">
      {label}
    </a>
  );
}

async function Collection({ block, locale }: { block: PublicHomeBlock; locale: Locale }) {
  const config = blockConfigSchemas.collection.safeParse(block.config);
  const content = blockContentSchemas.collection.safeParse(block.content);
  if (!config.success || !content.success) return null;
  const data = await loadCollectionCards(locale, config.data.categoryId, config.data.limit);
  if (!data) return null;
  const t = await getTranslations({ locale, namespace: 'home' });
  return (
    <section className={styles.band} aria-labelledby={`hb-${block.id}`}>
      <div className={styles.inner}>
        <div className={styles.head}>
          <h2 id={`hb-${block.id}`}>{content.data.title}</h2>
          <Link className="mg-link-nav" href={data.href}>
            {t('seeAll')}
          </Link>
        </div>
        <ul className={styles.cards}>
          {data.cards.map((c, i) => (
            <ProductCard key={c.id} card={c} priority={i < 2} />
          ))}
        </ul>
      </div>
    </section>
  );
}

async function CategoryTiles({ block, locale }: { block: PublicHomeBlock; locale: Locale }) {
  const config = blockConfigSchemas.category_tiles.safeParse(block.config);
  const content = blockContentSchemas.category_tiles.safeParse(block.content);
  if (!config.success || !content.success) return null;
  const tiles = await loadTiles(locale, config.data.categoryIds);
  if (tiles.length === 0) return null;
  const title = content.data.title;
  return (
    <section
      className={styles.band}
      {...(title
        ? { 'aria-labelledby': `hb-${block.id}` }
        : { 'aria-label': tiles.map((n) => n.name).join(', ') })}
    >
      <div className={styles.inner}>
        {title ? <h2 id={`hb-${block.id}`}>{title}</h2> : null}
        <ul className={styles.tiles}>
          {tiles.map((n) => (
            <li key={n.id}>
              <Link className={styles.tile} href={n.href}>
                <span>{n.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * Published home blocks in stored order. Each block validates its own config/content again and is
 * skipped on mismatch, so one bad block never breaks the page. Exactly one h1: the first hero, or a
 * visually hidden one when no hero is present.
 */
export async function HomeBlocks({
  blocks,
  locale,
  fallbackTitle,
}: {
  blocks: readonly PublicHomeBlock[];
  locale: Locale;
  fallbackTitle: string;
}) {
  const firstHero = blocks.find((b) => b.type === 'hero')?.id;
  return (
    <>
      {firstHero ? null : <h1 className={styles.sr}>{fallbackTitle}</h1>}
      {blocks.map((block) => {
        switch (block.type) {
          case 'hero': {
            const config = blockConfigSchemas.hero.safeParse(block.config);
            const content = blockContentSchemas.hero.safeParse(block.content);
            if (!config.success || !content.success) return null;
            const Title = block.id === firstHero ? 'h1' : 'h2';
            return (
              <section
                key={block.id}
                className={styles.hero}
                data-surface="deep"
                data-align={config.data.align}
                aria-labelledby={`hb-${block.id}`}
              >
                <div className={styles.inner}>
                  <div className={styles.copy}>
                    <Title id={`hb-${block.id}`}>{content.data.title}</Title>
                    {content.data.subtitle ? (
                      <p className={styles.lead}>{content.data.subtitle}</p>
                    ) : null}
                    <Cta to={safe(config.data.ctaHref)} label={content.data.ctaLabel} />
                  </div>
                </div>
              </section>
            );
          }
          case 'collection':
            return <Collection key={block.id} block={block} locale={locale} />;
          case 'category_tiles':
            return <CategoryTiles key={block.id} block={block} locale={locale} />;
          case 'banner': {
            const config = blockConfigSchemas.banner.safeParse(block.config);
            const content = blockContentSchemas.banner.safeParse(block.content);
            if (!config.success || !content.success) return null;
            return (
              <div key={block.id} className={styles.banner} data-tone={config.data.tone}>
                <div className={styles.inner}>
                  <p>{content.data.text}</p>
                  <Cta to={safe(config.data.href)} label={content.data.ctaLabel} ghost />
                </div>
              </div>
            );
          }
          case 'rich_text': {
            const body = block.content['body'];
            if (!Array.isArray(body) || body.length === 0) return null;
            return (
              <div key={block.id} className={styles.band}>
                <div className={styles.inner}>
                  <Markdown nodes={body as MdBlock[]} depth={1} />
                </div>
              </div>
            );
          }
        }
      })}
    </>
  );
}
