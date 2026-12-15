'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { hasPermission } from '@/components/admin/access';
import { ADMIN_SECTIONS, type AdminSection } from '@/components/admin/sections';
import { UserMenu } from '@/components/admin/UserMenu';
import { CaveA, WORDMARK_TEXT } from './Wordmark';
import styles from './AdminShell.module.css';

type NavLabel = 'home' | AdminSection['label'];

interface NavItem {
  href: string;
  label: NavLabel;
  /** Hidden when the signed-in staff member lacks this permission code. */
  permission?: string;
  /** Rail group heading (nested list) instead of a top-level item. */
  group?: AdminSection['group'];
}

/** Navigation grows with the admin areas (IA §3). */
const NAV: readonly NavItem[] = [
  { href: '/admin', label: 'home' },
  ...ADMIN_SECTIONS.map((section) => ({
    href: section.href,
    label: section.label,
    permission: section.permission,
    group: section.group,
  })),
];

const GROUP_LABEL = { catalog: 'navCatalog' } as const;

type RailEntry =
  | { kind: 'item'; item: NavItem }
  | { kind: 'group'; group: NonNullable<NavItem['group']>; items: NavItem[] };

/** Top-level items in order; a group appears once, at the position of its first item. */
function buildRail(items: readonly NavItem[]): RailEntry[] {
  const out: RailEntry[] = [];
  for (const item of items) {
    if (!item.group) {
      out.push({ kind: 'item', item });
      continue;
    }
    const existing = out.find((e) => e.kind === 'group' && e.group === item.group);
    if (existing && existing.kind === 'group') existing.items.push(item);
    else out.push({ kind: 'group', group: item.group, items: [item] });
  }
  return out;
}

/** Breadcrumb for a section page; null on the dashboard and unknown paths. */
function breadcrumbFor(pathname: string, items: readonly NavItem[]): NavItem | null {
  return (
    items.find(
      (item) =>
        item.href !== '/admin' && (pathname === item.href || pathname.startsWith(`${item.href}/`)),
    ) ?? null
  );
}

export interface AdminShellProps {
  user: { fullName: string; roleName: string };
  permissions: readonly string[];
  showEnvBadge: boolean;
  children: ReactNode;
}

/**
 * Admin chrome (pages/admin-shell.md). Rail is 256px, collapsible to 64px at >=1024px; below that it
 * is an overlay drawer opened from the top bar. Permission filtering uses the server principal.
 */
export function AdminShell({ user, permissions, showEnvBadge, children }: AdminShellProps) {
  const t = useTranslations('admin');
  const s = useTranslations('admin.shell');
  const c = useTranslations('common');
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pathname = usePathname();
  const items = NAV.filter((item) => hasPermission(permissions, item.permission));
  const railEntries = buildRail(items);
  const crumbs = breadcrumbFor(pathname, items);

  function navLink(item: NavItem) {
    const current =
      pathname === item.href || (item.href !== '/admin' && pathname.startsWith(`${item.href}/`));
    return (
      <Link
        href={item.href}
        className={styles.link}
        aria-current={current ? 'page' : undefined}
        onClick={() => setDrawerOpen(false)}
      >
        <span className={collapsed ? styles.visuallyHidden : undefined}>{t(item.label)}</span>
      </Link>
    );
  }

  return (
    <div className={styles.shell}>
      <a className={styles.skip} href="#main">
        {c('skipToContent')}
      </a>
      <aside
        className={[
          styles.rail,
          collapsed ? styles.railCollapsed : '',
          drawerOpen ? styles.railOpen : '',
        ].join(' ')}
        data-surface="deep"
        onKeyDown={(event) => {
          if (event.key === 'Escape') setDrawerOpen(false);
        }}
      >
        <span className={styles.brand}>
          {collapsed ? (
            <CaveA className={styles.glyph} />
          ) : (
            <>
              {WORDMARK_TEXT}
              <CaveA className={styles.glyph} />
            </>
          )}
        </span>
        <nav aria-label={t('navLabel')}>
          <ul className={styles.list}>
            {railEntries.map((entry) =>
              entry.kind === 'item' ? (
                <li key={entry.item.href}>{navLink(entry.item)}</li>
              ) : (
                <li key={entry.group}>
                  <span
                    id={`rail-group-${entry.group}`}
                    className={collapsed ? styles.visuallyHidden : styles.groupLabel}
                  >
                    {t(GROUP_LABEL[entry.group])}
                  </span>
                  <ul className={styles.list} aria-labelledby={`rail-group-${entry.group}`}>
                    {entry.items.map((item) => (
                      <li key={item.href}>{navLink(item)}</li>
                    ))}
                  </ul>
                </li>
              ),
            )}
          </ul>
        </nav>
        <button
          type="button"
          className={styles.collapseBtn}
          aria-expanded={!collapsed}
          aria-label={collapsed ? s('expand') : s('collapse')}
          onClick={() => setCollapsed((v) => !v)}
        >
          {collapsed ? '»' : '«'}
        </button>
      </aside>
      <div className={styles.body}>
        <header className={styles.top}>
          <button
            type="button"
            className={styles.menuBtn}
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((v) => !v)}
          >
            {drawerOpen ? s('closeMenu') : s('openMenu')}
          </button>
          <nav aria-label={s('breadcrumbLabel')} className={styles.crumbs}>
            {crumbs === null ? (
              <span>{t('title')}</span>
            ) : (
              <ol className={styles.crumbList}>
                <li className={styles.crumbHide}>{s('crumbRoot')}</li>
                {crumbs.group && <li>{t(GROUP_LABEL[crumbs.group])}</li>}
                <li aria-current="page">{t(crumbs.label)}</li>
              </ol>
            )}
          </nav>
          {showEnvBadge && <span className={styles.envBadge}>{s('envBadge')}</span>}
          <div className={styles.account}>
            <UserMenu fullName={user.fullName} roleName={user.roleName} />
          </div>
        </header>
        <main id="main" className={styles.main} tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
