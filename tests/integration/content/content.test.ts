import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  auditLog,
  categories,
  contentPages,
  homeBlocks,
  homeBlockTranslations,
  siteSettings,
} from '@/db/schema';
import type {
  AdminBlockPreviewItem,
  AdminBlockView,
  AdminNavigationView,
  AdminPageView,
  PublicHomeView,
  PublicNavigationView,
  PublicPageView,
} from '@/contracts/content';
import { createPublicContentRoutes } from '@/server/content';
import { hostReq, ORIGIN } from '../../helpers/http';
import {
  adminRequest,
  createStaffEnv,
  problemOf,
  refreshStepUp,
  signedIn,
  withId,
  type StaffEnv,
} from '../../helpers/staff';

let env: StaffEnv;
let editor: { id: string; cookie: string };
let settingsAdmin: { id: string; cookie: string };
let settingsReader: { id: string; cookie: string };
let pub: ReturnType<typeof createPublicContentRoutes>;

const db = () => env.handle.db;
const c = () => env.content;
let seq = 0;
const uniq = (p: string) => `${p}-${++seq}-${Math.random().toString(36).slice(2, 6)}`;

const publicGet = (path: string) => hostReq(`${ORIGIN}${path}`);
const getPage = (slug: string, query = '') =>
  pub.pageGet(publicGet(`/api/v1/content/pages/${slug}${query}`), {
    params: Promise.resolve({ slug }),
  } as never);
const getHome = (query = '') => pub.home(publicGet(`/api/v1/content/home${query}`));
const getNav = (query = '') => pub.navigation(publicGet(`/api/v1/content/navigation${query}`));
const getContact = () => pub.contact(publicGet('/api/v1/content/settings/contact'));

const send = (
  handler: (r: Request, c?: never) => Promise<Response>,
  path: string,
  init: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    cookie?: string;
    id?: string;
  },
) =>
  handler(
    adminRequest(path, {
      method: init.method ?? 'POST',
      cookie: init.cookie ?? editor.cookie,
      body: init.body,
    }),
    (init.id ? withId(init.id) : undefined) as never,
  );

const tr = (title: string, over: Record<string, unknown> = {}) => ({ title, ...over });

async function newPage(over: Record<string, unknown> = {}): Promise<AdminPageView> {
  const res = await send(c().pageCreate, '/api/v1/admin/pages', {
    body: {
      translations: { az: tr(uniq('Səhifə'), { bodyMarkdown: 'Salam **dünya**' }), ...over },
    },
  });
  expect(res.status).toBe(201);
  return (await res.json()) as AdminPageView;
}
const publish = (p: { id: string; version: number }) =>
  send(c().pagePublish, `/api/v1/admin/pages/${p.id}/publish`, {
    id: p.id,
    body: { version: p.version },
  });
async function publishedPage(over: Record<string, unknown> = {}): Promise<AdminPageView> {
  const p = await newPage(over);
  const res = await publish(p);
  expect(res.status).toBe(200);
  return (await res.json()) as AdminPageView;
}

const heroBody = (over: Record<string, unknown> = {}) => ({
  type: 'hero',
  status: 'published',
  config: { align: 'center' },
  translations: { az: { title: 'Xoş gəldiniz' } },
  ...over,
});
async function newBlock(over: Record<string, unknown> = {}): Promise<AdminBlockView> {
  const res = await send(c().blockCreate, '/api/v1/admin/home-blocks', { body: heroBody(over) });
  expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
  return (await res.json()) as AdminBlockView;
}
const auditFor = async (action: string, id?: string) =>
  (await db().select().from(auditLog)).filter(
    (a) => a.action === action && (id === undefined || a.entityId === id),
  );

beforeAll(async () => {
  env = await createStaffEnv();
  pub = createPublicContentRoutes({ deps: env.deps });
  editor = await signedIn(env, 'Content editor', ['content.write']);
  settingsAdmin = await signedIn(env, 'Settings admin', ['settings.read', 'settings.write']);
  settingsReader = await signedIn(env, 'Settings reader', ['settings.read']);
  // Isolate from the seeded pages and blocks: other tests assert on exact lists.
  await db().delete(homeBlocks);
});
afterAll(async () => {
  await env.close();
});

describe('public pages', () => {
  it('serves only published pages; drafts and unknown slugs are 404', async () => {
    const draft = await newPage();
    const slug = draft.translations.az?.slug as string;
    expect((await getPage(slug)).status).toBe(404);
    const live = await publishedPage();
    const res = await getPage(live.translations.az?.slug as string);
    expect(res.status).toBe(200);
    const body = (await res.json()) as PublicPageView;
    expect(body.locale).toBe('az');
    expect(body.body[0]?.type).toBe('paragraph');
    expect((await getPage('does-not-exist')).status).toBe(404);
    expect((await getPage('Bad_Slug!')).status).toBe(404);
    // unpublish takes it down again
    const un = await send(c().pageUnpublish, `/api/v1/admin/pages/${live.id}/unpublish`, {
      id: live.id,
      body: { version: live.version },
    });
    expect(un.status).toBe(200);
    expect((await getPage(live.translations.az?.slug as string)).status).toBe(404);
  });

  it('en is served only where an en translation exists; az slug does not answer for en', async () => {
    const azSlug = uniq('yalniz-az');
    const both = uniq('ikisi');
    const onlyAz = await publishedPage({ az: tr('Yalnız az', { slug: azSlug }) });
    const bothPage = await publishedPage({
      az: tr('İkisi', { slug: both }),
      en: tr('Both', { slug: `${both}-en`, bodyMarkdown: 'Hello' }),
    });
    expect((await getPage(azSlug, '?locale=en')).status).toBe(404);
    const en = await getPage(`${both}-en`, '?locale=en');
    expect(en.status).toBe(200);
    const enBody = (await en.json()) as PublicPageView;
    expect(enBody.title).toBe('Both');
    expect(enBody.alternates).toEqual([{ locale: 'az', slug: both }]);
    expect((await getPage(`${both}-en`)).status).toBe(404); // en slug is not an az slug
    expect(onlyAz.status).toBe('published');
    expect(bothPage.translations.en?.slug).toBe(`${both}-en`);
  });

  it('neutralises hostile Markdown in the response', async () => {
    const slug = uniq('hostile');
    await publishedPage({
      az: tr('Hostile', {
        slug,
        bodyMarkdown:
          '<script>alert(1)</script>\n\n[x](javascript:alert(1))\n\n![i](javascript:alert(2))',
      }),
    });
    const text = JSON.stringify(await (await getPage(slug)).json());
    expect(text).not.toMatch(/"href":"javascript/i);
    expect(text).not.toContain('"type":"html"');
    expect(text).toContain('<script>'); // kept as literal text
  });
});

describe('public home blocks', () => {
  it('shows published blocks inside their schedule, ordered by position', async () => {
    await db().delete(homeBlocks);
    const now = env.clock.now.getTime();
    const iso = (ms: number) => new Date(now + ms).toISOString();
    const second = await newBlock({ translations: { az: { title: 'second' } } });
    const first = await newBlock({ translations: { az: { title: 'first' } } });
    await newBlock({ status: 'draft', translations: { az: { title: 'draft' } } });
    await newBlock({ startsAt: iso(3_600_000), translations: { az: { title: 'future' } } });
    await newBlock({
      startsAt: iso(-7_200_000),
      endsAt: iso(-3_600_000),
      translations: { az: { title: 'expired' } },
    });
    await newBlock({
      startsAt: iso(-3_600_000),
      endsAt: iso(3_600_000),
      translations: { az: { title: 'running' } },
    });
    const reorder = await send(c().blocksReorder, '/api/v1/admin/home-blocks/reorder', {
      method: 'PUT',
      body: {
        ids: [
          first.id,
          second.id,
          ...(await db().select({ id: homeBlocks.id }).from(homeBlocks))
            .map((r) => r.id)
            .filter((id) => id !== first.id && id !== second.id),
        ],
      },
    });
    expect(reorder.status).toBe(200);
    const home = (await (await getHome()).json()) as PublicHomeView;
    expect(home.blocks.map((b) => b.content.title)).toEqual(['first', 'second', 'running']);
    // window boundaries: ends_at is exclusive, starts_at inclusive
    env.clock.advance(3_600_000);
    const later = (await (await getHome()).json()) as PublicHomeView;
    expect(later.blocks.map((b) => b.content.title)).toEqual(['first', 'second', 'future']);
    env.clock.advance(-3_600_000);
  });

  it('skips a block with invalid stored config instead of failing', async () => {
    await db().delete(homeBlocks);
    const good = await newBlock({ translations: { az: { title: 'good' } } });
    const [bad] = await db()
      .insert(homeBlocks)
      .values({ type: 'hero', status: 'published', position: 99, config: { evil: '<x>' } })
      .returning();
    await db()
      .insert(homeBlockTranslations)
      .values({ blockId: bad!.id, locale: 'az', content: { title: 'bad' } });
    const [noText] = await db()
      .insert(homeBlocks)
      .values({ type: 'banner', status: 'published', position: 100, config: {} })
      .returning();
    await db()
      .insert(homeBlockTranslations)
      .values({ blockId: noText!.id, locale: 'az', content: {} });
    const res = await getHome();
    expect(res.status).toBe(200);
    const home = (await res.json()) as PublicHomeView;
    expect(home.blocks.map((b) => b.id)).toEqual([good.id]);
  });

  it('en falls back to az content per block; rich_text Markdown is rendered to an AST', async () => {
    await db().delete(homeBlocks);
    await newBlock({
      type: 'rich_text',
      config: {},
      translations: {
        az: { bodyMarkdown: 'Salam <script>x</script> [t](javascript:alert(1))' },
        en: { bodyMarkdown: '# English' },
      },
    });
    await newBlock({ translations: { az: { title: 'yalnız az' } } });
    const en = (await (await getHome('?locale=en')).json()) as PublicHomeView;
    expect(en.blocks.map((b) => b.contentLocale)).toEqual(['en', 'az']);
    expect(en.blocks[0]?.content.body).toMatchObject([{ type: 'heading' }]);
    const az = (await (await getHome()).json()) as PublicHomeView;
    expect(JSON.stringify(az.blocks[0]?.content)).not.toMatch(/"href":"javascript/i);
    expect(JSON.stringify(az.blocks[0]?.content)).not.toContain('bodyMarkdown');
  });
});

describe('admin home blocks', () => {
  it('validates typed configs with request pointers and rejects unsafe links', async () => {
    const bad = await send(c().blockCreate, '/api/v1/admin/home-blocks', {
      body: heroBody({ config: { ctaHref: 'javascript:alert(1)' }, translations: { az: {} } }),
    });
    expect(bad.status).toBe(422);
    const pointers = (await problemOf(bad)).errors?.map((e) => e.pointer) ?? [];
    expect(pointers).toContain('/config/ctaHref');
    expect(pointers).toContain('/translations/az/title');
    const unknown = await send(c().blockCreate, '/api/v1/admin/home-blocks', {
      body: heroBody({ type: 'carousel' }),
    });
    expect(unknown.status).toBe(422);
    const extra = await send(c().blockCreate, '/api/v1/admin/home-blocks', {
      body: heroBody({ config: { unknownKey: 1 } }),
    });
    expect(extra.status).toBe(422);
    const schedule = await send(c().blockCreate, '/api/v1/admin/home-blocks', {
      body: heroBody({ startsAt: '2027-01-02T00:00:00Z', endsAt: '2027-01-01T00:00:00Z' }),
    });
    expect(schedule.status).toBe(422);
  });

  it('updates with optimistic concurrency, audits, and invalidates the home tag', async () => {
    const block = await newBlock();
    env.invalidated.length = 0;
    const ok = await send(c().blockPatch, `/api/v1/admin/home-blocks/${block.id}`, {
      method: 'PATCH',
      id: block.id,
      body: { version: block.version, translations: { az: { title: 'Yeni' } } },
    });
    expect(ok.status).toBe(200);
    const updated = (await ok.json()) as AdminBlockView;
    expect(updated.version).toBe(block.version + 1);
    expect(updated.translations.az).toMatchObject({ title: 'Yeni' });
    expect(env.invalidated).toContain('content:home');
    const stale = await send(c().blockPatch, `/api/v1/admin/home-blocks/${block.id}`, {
      method: 'PATCH',
      id: block.id,
      body: { version: block.version, status: 'draft' },
    });
    expect(stale.status).toBe(412);
    expect((await problemOf(stale)).type).toMatch(/version-mismatch$/);
    expect(await auditFor('content.home_block.update', block.id)).toHaveLength(1);
    expect(await auditFor('content.home_block.create', block.id)).toHaveLength(1);
    // removing the en translation
    const withEn = await send(c().blockPatch, `/api/v1/admin/home-blocks/${block.id}`, {
      method: 'PATCH',
      id: block.id,
      body: { version: updated.version, translations: { en: { title: 'New' } } },
    });
    const enView = (await withEn.json()) as AdminBlockView;
    expect(enView.translations.en).toBeDefined();
    const removed = await send(c().blockPatch, `/api/v1/admin/home-blocks/${block.id}`, {
      method: 'PATCH',
      id: block.id,
      body: { version: enView.version, translations: { en: null } },
    });
    expect(((await removed.json()) as AdminBlockView).translations.en).toBeUndefined();
  });

  it('reorder needs the exact set of ids; preview includes drafts and flags visibility', async () => {
    await db().delete(homeBlocks);
    const a = await newBlock({ translations: { az: { title: 'a' } } });
    const b = await newBlock({ status: 'draft', translations: { az: { title: 'b' } } });
    const partial = await send(c().blocksReorder, '/api/v1/admin/home-blocks/reorder', {
      method: 'PUT',
      body: { ids: [a.id] },
    });
    expect(partial.status).toBe(409);
    const swap = await send(c().blocksReorder, '/api/v1/admin/home-blocks/reorder', {
      method: 'PUT',
      body: { ids: [b.id, a.id] },
    });
    expect(swap.status).toBe(200);
    const preview = await send(c().blocksPreview, '/api/v1/admin/home-blocks/preview?locale=az', {
      method: 'GET',
    });
    const body = (await preview.json()) as { items: AdminBlockPreviewItem[] };
    expect(body.items.map((i) => [i.id, i.visible])).toEqual([
      [b.id, false],
      [a.id, true],
    ]);
    expect(body.items[0]?.block?.content.title).toBe('b');
    expect((await auditFor('content.home_block.reorder')).length).toBeGreaterThan(0);
  });

  it('deletes a block', async () => {
    const block = await newBlock();
    const res = await send(c().blockDelete, `/api/v1/admin/home-blocks/${block.id}`, {
      method: 'DELETE',
      id: block.id,
    });
    expect(res.status).toBe(204);
    const again = await send(c().blockGet, `/api/v1/admin/home-blocks/${block.id}`, {
      method: 'GET',
      id: block.id,
    });
    expect(again.status).toBe(404);
  });
});

describe('admin pages', () => {
  it('creates a draft, derives the slug, enforces uniqueness per locale, audits', async () => {
    const title = uniq('Çatdırılma şərtləri');
    const p = await newPage({ az: tr(title) });
    expect(p.status).toBe('draft');
    expect(p.translations.az?.slug).toMatch(/^catdirilma-sertleri-/);
    expect(await auditFor('content.page.create', p.id)).toHaveLength(1);
    const dup = await send(c().pageCreate, '/api/v1/admin/pages', {
      body: { translations: { az: tr('Başqa', { slug: p.translations.az?.slug }) } },
    });
    expect(dup.status).toBe(409);
    expect((await problemOf(dup)).errors?.[0]?.pointer).toBe('/translations/az/slug');
    // the same slug in en is a different locale: allowed
    const other = await send(c().pageCreate, '/api/v1/admin/pages', {
      body: { translations: { az: tr(uniq('x')), en: tr('E', { slug: p.translations.az?.slug }) } },
    });
    expect(other.status).toBe(201);
    const badSlug = await send(c().pageCreate, '/api/v1/admin/pages', {
      body: { translations: { az: tr('x', { slug: 'Bad Slug' }) } },
    });
    expect(badSlug.status).toBe(422);
  });

  it('updates with a version check; stale versions get 412; tags are invalidated on publish', async () => {
    const p = await newPage();
    const patch = (version: number, translations: unknown) =>
      send(c().pagePatch, `/api/v1/admin/pages/${p.id}`, {
        method: 'PATCH',
        id: p.id,
        body: { version, translations },
      });
    const ok = await patch(p.version, { az: tr('Yenilənmiş', { bodyMarkdown: 'Yeni mətn' }) });
    expect(ok.status).toBe(200);
    const updated = (await ok.json()) as AdminPageView;
    expect(updated.version).toBe(p.version + 1);
    expect(updated.translations.az?.slug).toBe(p.translations.az?.slug); // slug kept
    expect((await patch(p.version, { az: tr('Köhnə') })).status).toBe(412);
    expect((await patch(updated.version, {})).status).toBe(422);
    env.invalidated.length = 0;
    const pub1 = await publish(updated);
    expect(pub1.status).toBe(200);
    expect(env.invalidated).toEqual(
      expect.arrayContaining(['content:pages', `content:page:${p.translations.az?.slug}`]),
    );
    const published = (await pub1.json()) as AdminPageView;
    expect((await publish(published)).status).toBe(409); // already published
    expect(await auditFor('content.page.publish', p.id)).toHaveLength(1);
    expect(await auditFor('content.page.update', p.id)).toHaveLength(1);
  });

  it('lists and searches pages; deletes custom pages only', async () => {
    const p = await newPage({ az: tr(uniq('Axtarilan')) });
    const list = await send(
      c().pagesList,
      `/api/v1/admin/pages?q=${p.translations.az?.title.slice(0, 8)}`,
      {
        method: 'GET',
      },
    );
    const items = ((await list.json()) as { items: { id: string }[] }).items;
    expect(items.some((i) => i.id === p.id)).toBe(true);
    const [seeded] = await db().select().from(contentPages).where(eq(contentPages.key, 'about'));
    const refuse = await send(c().pageDelete, `/api/v1/admin/pages/${seeded!.id}`, {
      method: 'DELETE',
      id: seeded!.id,
    });
    expect(refuse.status).toBe(409);
    const del = await send(c().pageDelete, `/api/v1/admin/pages/${p.id}`, {
      method: 'DELETE',
      id: p.id,
    });
    expect(del.status).toBe(204);
    expect(await auditFor('content.page.delete', p.id)).toHaveLength(1);
    expect(
      (await send(c().pageGet, `/api/v1/admin/pages/${p.id}`, { method: 'GET', id: p.id })).status,
    ).toBe(404);
  });
});

describe('navigation', () => {
  const put = (body: unknown, cookie?: string) =>
    send(c().navigationPut, '/api/v1/admin/navigation', {
      method: 'PUT',
      body,
      ...(cookie ? { cookie } : {}),
    });
  const label = (az: string, en?: string) => ({ az, ...(en ? { en } : {}) });

  it('replaces a menu with one level of children; public view resolves targets and labels', async () => {
    const page = await publishedPage({ az: tr('Haqqında', { slug: uniq('haqqinda') }) });
    const draftPage = await newPage();
    const [cat] = await db().insert(categories).values({ status: 'draft' }).returning();
    env.invalidated.length = 0;
    const res = await put({
      header: [
        {
          kind: 'page',
          pageId: page.id,
          labels: label('Haqqımızda', 'About'),
          children: [
            { kind: 'url', url: 'https://partner.example/x', labels: label('Tərəfdaş') },
            { kind: 'url', url: '/promo', labels: label('Aksiya'), status: 'draft' },
          ],
        },
        { kind: 'page', pageId: draftPage.id, labels: label('Qaralama') },
        { kind: 'category', categoryId: cat!.id, labels: label('Kateqoriya') },
      ],
    });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    expect(env.invalidated).toContain('content:navigation');
    const admin = (await res.json()) as AdminNavigationView;
    expect(admin.header).toHaveLength(3);
    expect(admin.header[0]?.children).toHaveLength(2);
    expect(await auditFor('content.navigation.replace')).not.toHaveLength(0);

    const azNav = (await (await getNav()).json()) as PublicNavigationView;
    // draft page target, draft category and the draft child are dropped
    expect(azNav.menus.header.map((i) => i.label)).toEqual(['Haqqımızda']);
    expect(azNav.menus.header[0]?.target).toEqual({
      kind: 'page',
      slug: page.translations.az?.slug,
    });
    expect(azNav.menus.header[0]?.children.map((i) => i.label)).toEqual(['Tərəfdaş']);
    const enNav = (await (await getNav('?locale=en')).json()) as PublicNavigationView;
    expect(enNav.menus.header.map((i) => i.label)).toEqual(['About']);
    expect(enNav.menus.header[0]?.children.map((i) => i.label)).toEqual(['Tərəfdaş']); // az fallback
  });

  it('rejects deeper nesting, unsafe urls, unknown targets and empty bodies', async () => {
    const deep = await put({
      header: [
        {
          kind: 'url',
          url: '/a',
          labels: label('A'),
          children: [
            {
              kind: 'url',
              url: '/b',
              labels: label('B'),
              children: [{ kind: 'url', url: '/c', labels: label('C') }],
            },
          ],
        },
      ],
    });
    expect(deep.status).toBe(422);
    for (const url of [
      'javascript:alert(1)',
      'http://plain.example',
      '//evil.example',
      'data:text/html,x',
      '/a b',
    ]) {
      const res = await put({ header: [{ kind: 'url', url, labels: label('X') }] });
      expect(res.status, url).toBe(422);
    }
    const missing = await put({
      header: [{ kind: 'page', pageId: crypto.randomUUID(), labels: label('X') }],
    });
    expect(missing.status).toBe(422);
    expect((await put({})).status).toBe(422);
    const noLabel = await put({ footer: [{ kind: 'url', url: '/x', labels: {} }] });
    expect(noLabel.status).toBe(422);
    // A failed replace leaves the previous menu intact.
    const before = (await (
      await send(c().navigationGet, '/api/v1/admin/navigation', { method: 'GET' })
    ).json()) as AdminNavigationView;
    await put({ header: [{ kind: 'url', url: '/ok', labels: label('Ok') }] });
    await put({ header: [{ kind: 'url', url: 'javascript:x', labels: label('Bad') }] });
    const after = (await (
      await send(c().navigationGet, '/api/v1/admin/navigation', { method: 'GET' })
    ).json()) as AdminNavigationView;
    expect(after.header.map((i) => i.url)).toEqual(['/ok']);
    expect(before).toBeDefined();
  });

  it('refuses to delete a page that a menu item points at', async () => {
    const page = await publishedPage();
    await put({ footer: [{ kind: 'page', pageId: page.id, labels: label('Link') }] });
    const del = await send(c().pageDelete, `/api/v1/admin/pages/${page.id}`, {
      method: 'DELETE',
      id: page.id,
    });
    expect(del.status).toBe(409);
    await put({ footer: [] });
  });
});

describe('settings', () => {
  const patch = (body: unknown, cookie = settingsAdmin.cookie) =>
    send(c().settingsPatch, '/api/v1/admin/settings', { method: 'PATCH', body, cookie });

  it('serves [DEMO] defaults publicly and to staff before anything is saved', async () => {
    await db().delete(siteSettings);
    const contact = (await (await getContact()).json()) as Record<string, string>;
    expect(contact.legalName).toMatch(/^\[DEMO\]/);
    expect(Object.keys(contact).sort()).toEqual(
      ['address', 'email', 'legalName', 'phone', 'taxId', 'workingHours'].sort(),
    );
    const admin = await send(c().settingsGet, '/api/v1/admin/settings', {
      method: 'GET',
      cookie: settingsReader.cookie,
    });
    expect(admin.status).toBe(200);
  });

  it('PATCH merges fields, audits, invalidates, and requires settings.write plus step-up', async () => {
    env.invalidated.length = 0;
    const res = await patch({
      contact: { phone: '+994 12 000 00 00', email: 'info@magara.example' },
    });
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    const contact = (await (await getContact()).json()) as Record<string, string>;
    expect(contact.phone).toBe('+994 12 000 00 00');
    expect(contact.legalName).toMatch(/^\[DEMO\]/); // untouched fields keep their value
    expect(env.invalidated).toContain('content:settings');
    expect(await auditFor('settings.contact.update')).toHaveLength(1);
    // only a reader: forbidden; anonymous: 401
    expect((await patch({ contact: { phone: '1' } }, settingsReader.cookie)).status).toBe(403);
    expect((await patch({ contact: { phone: '1' } }, '')).status).toBe(401);
    // validation: bad email, unknown field, empty patch
    expect((await patch({ contact: { email: 'not-an-email' } })).status).toBe(422);
    expect((await patch({ contact: { password: 'x' } })).status).toBe(422);
    expect((await patch({ contact: {} })).status).toBe(422);
    // step-up: stale verification is refused until refreshed
    env.clock.advance(11 * 60_000);
    const stale = await patch({ contact: { phone: '+994 12 111 11 11' } });
    expect(stale.status).toBe(401);
    expect((await problemOf(stale)).type).toMatch(/two-factor-required$/);
    await refreshStepUp(env, settingsAdmin);
    expect((await patch({ contact: { phone: '+994 12 111 11 11' } })).status).toBe(200);
  });

  it('a corrupt stored value falls back to the defaults instead of a 500', async () => {
    await db()
      .insert(siteSettings)
      .values({ key: 'contact', value: { legalName: 5 } })
      .onConflictDoUpdate({ target: siteSettings.key, set: { value: { legalName: 5 } } });
    const res = await getContact();
    expect(res.status).toBe(200);
    expect(((await res.json()) as Record<string, string>).legalName).toMatch(/^\[DEMO\]/);
  });
});

describe('permissions', () => {
  it('anonymous callers get 401, other roles 403, on read and write endpoints', async () => {
    const nobody = await signedIn(env, 'No content access', ['orders.read']);
    const p = await newPage();
    const cases: [
      string,
      (r: Request, c?: never) => Promise<Response>,
      string,
      string,
      string | undefined,
    ][] = [
      ['pages list', c().pagesList, '/api/v1/admin/pages', 'GET', undefined],
      ['page get', c().pageGet, `/api/v1/admin/pages/${p.id}`, 'GET', p.id],
      ['blocks list', c().blocksList, '/api/v1/admin/home-blocks', 'GET', undefined],
      ['navigation get', c().navigationGet, '/api/v1/admin/navigation', 'GET', undefined],
      ['page delete', c().pageDelete, `/api/v1/admin/pages/${p.id}`, 'DELETE', p.id],
    ];
    for (const [name, handler, path, method, id] of cases) {
      const init = { method: method as 'GET', ...(id ? { id } : {}) };
      expect((await send(handler, path, { ...init, cookie: '' })).status, `${name} anonymous`).toBe(
        401,
      );
      expect(
        (await send(handler, path, { ...init, cookie: nobody.cookie })).status,
        `${name} other role`,
      ).toBe(403);
    }
    // settings.read alone cannot touch content; content.write alone cannot read settings
    expect(
      (
        await send(c().pagesList, '/api/v1/admin/pages', {
          method: 'GET',
          cookie: settingsReader.cookie,
        })
      ).status,
    ).toBe(403);
    expect((await send(c().settingsGet, '/api/v1/admin/settings', { method: 'GET' })).status).toBe(
      403,
    );
    // the failed attempts wrote nothing
    expect((await db().select().from(contentPages).where(eq(contentPages.id, p.id))).length).toBe(
      1,
    );
  });
});
