'use client';
import Link from 'next/link';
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
}

/** Navigation grows with the admin areas (IA §3). */
const NAV: readonly NavItem[] = [
  { href: '/admin', label: 'home' },
  ...ADMIN_SECTIONS.map((section) => ({
    href: section.href,
    label: section.label,
    permission: section.permission,
  })),
];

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
  const items = NAV.filter((item) => hasPermission(permissions, item.permission));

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
            {items.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={styles.link} onClick={() => setDrawerOpen(false)}>
                  <span className={collapsed ? styles.visuallyHidden : undefined}>
                    {t(item.label)}
                  </span>
                </Link>
              </li>
            ))}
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
            <span>{t('title')}</span>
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
