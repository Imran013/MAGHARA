'use client';
import type { ComponentProps } from 'react';
import { Link, usePathname } from '@/i18n/navigation';

type Props = ComponentProps<typeof Link>;

/** Link that marks the current page with aria-current="page". */
export function NavLink({ href, ...rest }: Props) {
  const pathname = usePathname();
  const current = typeof href === 'string' && href === pathname;
  return <Link href={href} aria-current={current ? 'page' : undefined} {...rest} />;
}
