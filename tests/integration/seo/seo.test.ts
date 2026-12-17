import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbHandle } from '@/db/driver';
import type { Db } from '@/server/context';
import { CONTACT_DEFAULTS } from '@/contracts/content';
import {
  absoluteUrl,
  buildRobots,
  canonicalUrl,
  createSitemapRoutes,
  isRefinedQuery,
  listingRobots,
  MAX_URLS,
  organizationJsonLd,
  renderSitemap,
  serializeJsonLd,
  stripTracking,
  xmlEscape,
} from '@/server/seo';
import { createMigratedDb, sqlRows } from '../db/helpers';

/** Sitemaps, robots, canonical rules and Organization JSON-LD (MG-220). Synthetic data. */
const ORIGIN = 'https://magara.example';
const run = Math.random().toString(36).slice(2, 8);
let h: DbHandle;

const idOf = async (q: string): Promise<string> => String((await sqlRows(h, q))[0]?.id);

async function category(
  slugs: { az?: string; en?: string },
  status = 'published',
  parent: string | null = null,
) {
  const id = await idOf(
    `INSERT INTO categories (parent_id, status) VALUES (${parent ? `'${parent}'` : 'NULL'}, '${status}') RETURNING id::text AS id`,
  );
  for (const [l, s] of Object.entries(slugs)) {
    await sqlRows(
      h,
      `INSERT INTO category_translations (category_id, locale, name, slug, search_name) VALUES ('${id}', '${l}', 'C', '${s}', 'c')`,
    );
  }
  return id;
}

async function product(
  kind: 'standard' | 'gift_box',
  status: string,
  slugs: { az?: string; en?: string },
  cat: string,
) {
  const id = await idOf(`INSERT INTO products (kind) VALUES ('${kind}') RETURNING id::text AS id`);
  await sqlRows(
    h,
    `INSERT INTO product_categories (product_id, category_id) VALUES ('${id}', '${cat}')`,
  );
  for (const [l, s] of Object.entries(slugs)) {
    await sqlRows(
      h,
      `INSERT INTO product_translations (product_id, locale, name, slug, search_name) VALUES ('${id}', '${l}', 'P', '${s}', 'p')`,
    );
  }
  if (status !== 'draft') {
    const at = status === 'published' ? 'now()' : 'NULL';
    // fixture shortcut: the publish-completeness triggers (variants, media, composition) are not under test here
    await sqlRows(
      h,
      `SET session_replication_role = replica;
       UPDATE products SET status = '${status}', primary_category_id = '${cat}', published_at = ${at} WHERE id = '${id}';
       RESET session_replication_role`,
    );
  }
  return id;
}

const routes = () =>
  createSitemapRoutes({
    origin: () => ORIGIN,
    db: async () => h.db as unknown as Db,
    now: () => new Date('2026-12-17T00:00:00Z'),
  });
const text = async (r: Promise<Response>) => (await r).text();

beforeAll(async () => {
  h = await createMigratedDb();
});
afterAll(async () => {
  await h.close();
});

describe('sitemaps', () => {
  it('index points to both locale files with absolute configured-origin URLs', async () => {
    const res = await routes().index();
    expect(res.headers.get('content-type')).toContain('application/xml');
    const xml = await res.text();
    expect(xml).toContain(`<loc>${ORIGIN}/sitemap-az.xml</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/sitemap-en.xml</loc>`);
  });

  it('lists only published entities; en only with an en translation; hreflang matches', async () => {
    const root = await category({ az: `kat-${run}`, en: `cat-${run}` });
    const child = await category({ az: `alt-${run}` }, 'published', root); // no en
    await category({ az: `draft-${run}` }, 'draft');
    await product('standard', 'published', { az: `both-${run}`, en: `both-en-${run}` }, root);
    await product('standard', 'published', { az: `azonly-${run}` }, root);
    await product('standard', 'draft', { az: `drft-${run}`, en: `drft-en-${run}` }, root);
    await product('standard', 'archived', { az: `arch-${run}`, en: `arch-en-${run}` }, root);
    await product('gift_box', 'published', { az: `qutu-${run}`, en: `box-${run}` }, root);

    const az = await text(routes().az());
    const en = await text(routes().en());

    expect(az).toContain(`<loc>${ORIGIN}/kataloq/kat-${run}</loc>`);
    expect(az).toContain(`<loc>${ORIGIN}/kataloq/kat-${run}/alt-${run}</loc>`);
    expect(az).toContain(`<loc>${ORIGIN}/mehsul/both-${run}</loc>`);
    expect(az).toContain(`<loc>${ORIGIN}/mehsul/azonly-${run}</loc>`);
    expect(az).toContain(`<loc>${ORIGIN}/hediyye-qutulari/qutu-${run}</loc>`);
    expect(az).not.toContain(`drft-${run}`);
    expect(az).not.toContain(`arch-${run}`);
    expect(az).not.toContain(`draft-${run}`);

    expect(en).toContain(`<loc>${ORIGIN}/en/product/both-en-${run}</loc>`);
    expect(en).toContain(`<loc>${ORIGIN}/en/gift-boxes/box-${run}</loc>`);
    expect(en).toContain(`<loc>${ORIGIN}/en/catalog/cat-${run}</loc>`);
    expect(en).not.toContain(`azonly-${run}`);
    expect(en).not.toContain(`alt-${run}`); // child has no en translation
    expect(en).not.toContain(`drft-en-${run}`);

    // hreflang: both-locale product links az, en, x-default; az-only product carries none.
    const entry = (xml: string, slug: string) =>
      xml.split('<url>').find((u) => u.includes(`/${slug}</loc>`)) ?? '';
    const both = entry(az, `mehsul/both-${run}`);
    expect(both).toContain(`hreflang="az" href="${ORIGIN}/mehsul/both-${run}"`);
    expect(both).toContain(`hreflang="en" href="${ORIGIN}/en/product/both-en-${run}"`);
    expect(both).toContain(`hreflang="x-default" href="${ORIGIN}/mehsul/both-${run}"`);
    expect(both).toMatch(/<lastmod>\d{4}-\d\d-\d\dT/);
    expect(entry(az, `mehsul/azonly-${run}`)).not.toContain('xhtml:link');
    expect(child).toBeTruthy();
  });

  it('includes static routes and published content pages only when published and indexable', async () => {
    const azBefore = await text(routes().az());
    expect(azBefore).toContain(`<loc>${ORIGIN}/</loc>`);
    expect(azBefore).toContain(`<loc>${ORIGIN}/kataloq</loc>`);
    expect(azBefore).not.toContain('/haqqimizda'); // seeded draft

    await sqlRows(
      h,
      `UPDATE content_pages SET status = 'published', published_at = now() WHERE key = 'about'`,
    );
    // seeded az rows are noindex until an editor clears the flag
    await sqlRows(
      h,
      `UPDATE content_page_translations SET noindex = false WHERE slug = 'haqqimizda'`,
    );
    await sqlRows(
      h,
      `INSERT INTO content_page_translations (page_id, locale, slug, title)
       SELECT id, 'en', 'about-us', 'About' FROM content_pages WHERE key = 'about'`,
    );
    const az = await text(routes().az());
    const en = await text(routes().en());
    expect(az).toContain(`<loc>${ORIGIN}/haqqimizda</loc>`);
    expect(en).toContain(`<loc>${ORIGIN}/en/about</loc>`);
    expect(en).not.toContain('/en/privacy-policy'); // still draft

    await sqlRows(
      h,
      `UPDATE content_page_translations SET noindex = true WHERE locale = 'en' AND slug = 'about-us'`,
    );
    expect(await text(routes().en())).not.toContain('/en/about');
  });

  it('never reflects the request host: output depends only on the configured origin', async () => {
    const a = await text(routes().index());
    expect(a).not.toContain('evil.example');
    expect(routes().index.length).toBe(0); // handlers take no request
  });

  it('caps each sitemap file at 50,000 URLs', () => {
    const pages = Array.from({ length: MAX_URLS + 5 }, (_, i) => ({
      paths: { az: `/mehsul/p-${i}` },
      lastmod: null,
    }));
    const xml = renderSitemap(pages, 'az', ORIGIN);
    expect(xml.split('<url>').length - 1).toBe(MAX_URLS);
  });

  it('escapes XML special characters', () => {
    expect(xmlEscape(`a&b<c>"d"'e'`)).toBe('a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;');
  });
});

describe('robots', () => {
  it('disallows private and faceted paths and references the sitemap index', () => {
    const r = buildRobots({ origin: ORIGIN, admin: false });
    for (const p of ['/admin', '/api', '/sebet', '/sifaris', '/hesab', '/odenis']) {
      expect(r.rules.disallow).toContain(p);
    }
    expect(r.rules.disallow).toContain('/en/cart');
    expect(r.rules.disallow).toContain('/en/checkout');
    expect(r.rules.disallow).toContain('/*?*brand=');
    expect(r.rules.disallow).toContain('/*?*q=');
    expect(r.sitemap).toBe(`${ORIGIN}/sitemap.xml`);
  });

  it('admin origin gets a full disallow', () => {
    const r = buildRobots({ origin: ORIGIN, admin: true });
    expect(r.rules.disallow).toEqual(['/']);
    expect(r.sitemap).toBeUndefined();
  });
});

describe('canonical rules', () => {
  it('strips query and hash from the canonical, keeping the path on the configured origin', () => {
    expect(canonicalUrl('/kataloq/x?sort=price&utm_source=a&page=2#top', ORIGIN)).toBe(
      `${ORIGIN}/kataloq/x`,
    );
    // an absolute URL on another host cannot move the canonical off the configured origin
    expect(canonicalUrl('https://evil.example/kataloq/x?q=1', ORIGIN)).toBe(`${ORIGIN}/kataloq/x`);
    expect(absoluteUrl(ORIGIN, '/a')).toBe(`${ORIGIN}/a`);
  });

  it('marks filtered, sorted, paged and search listings noindex,follow', () => {
    expect(listingRobots(new URLSearchParams('brand=x'))).toEqual({ index: false, follow: true });
    expect(listingRobots(new URLSearchParams('q=ring'))).toEqual({ index: false, follow: true });
    expect(listingRobots({ page: '2' })).toEqual({ index: false, follow: true });
    expect(listingRobots(new URLSearchParams(''))).toEqual({ index: true, follow: true });
    expect(isRefinedQuery(new URLSearchParams('utm_source=a'))).toBe(false);
  });

  it('removes tracking params but keeps filters', () => {
    const out = stripTracking(new URLSearchParams('utm_source=a&gclid=1&brand=x&fbclid=2'));
    expect(out.toString()).toBe('brand=x');
  });
});

describe('Organization JSON-LD', () => {
  it('omits [DEMO] placeholders', () => {
    const ld = organizationJsonLd({ origin: ORIGIN, contact: CONTACT_DEFAULTS });
    expect(ld).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Organization',
      url: ORIGIN,
    });
  });

  it('includes real values, logo and contact point', () => {
    const ld = organizationJsonLd({
      origin: ORIGIN,
      logoUrl: `${ORIGIN}/logo.png`,
      contact: {
        ...CONTACT_DEFAULTS,
        legalName: 'Mağara MMC',
        phone: '+994 12 000 00 00',
        email: 'info@magara.example',
      },
    });
    expect(ld['name']).toBe('Mağara MMC');
    expect(ld['logo']).toBe(`${ORIGIN}/logo.png`);
    expect(ld['contactPoint']).toEqual([
      {
        '@type': 'ContactPoint',
        contactType: 'customer service',
        telephone: '+994 12 000 00 00',
        email: 'info@magara.example',
      },
    ]);
    expect(ld).not.toHaveProperty('address');
  });

  it('omits blank contact values as well as [DEMO] placeholders', () => {
    const ld = organizationJsonLd({
      origin: ORIGIN,
      contact: { ...CONTACT_DEFAULTS, legalName: '  ', phone: '', email: '' },
    });
    expect(ld).not.toHaveProperty('name');
    expect(ld).not.toHaveProperty('contactPoint');
  });

  it('serialization cannot close the script element', () => {
    const out = serializeJsonLd({ name: '</script><script>alert(1)</script>\u2028' });
    expect(out).not.toContain('<');
    expect(out).not.toContain('\u2028');
    expect(JSON.parse(out)).toEqual({ name: '</script><script>alert(1)</script>\u2028' });
  });
});
