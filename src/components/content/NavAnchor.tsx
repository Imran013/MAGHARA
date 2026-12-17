'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

export interface NavEntry {
  readonly id: string;
  readonly href: string;
  readonly label: string;
  readonly external: boolean;
}

/** Link of a CMS-managed menu: plain anchor for external targets, `aria-current` for the open page. */
export function NavAnchor({
  entry,
  className,
  prefetch,
  children,
}: {
  entry: NavEntry;
  className?: string | undefined;
  prefetch?: false | undefined;
  children?: ReactNode;
}) {
  const pathname = usePathname();
  const content = children ?? entry.label;
  if (entry.external) {
    return (
      <a className={className} href={entry.href} rel="noopener noreferrer">
        {content}
      </a>
    );
  }
  return (
    <Link
      className={className}
      href={entry.href}
      prefetch={prefetch ?? null}
      aria-current={pathname === entry.href ? 'page' : undefined}
    >
      {content}
    </Link>
  );
}
