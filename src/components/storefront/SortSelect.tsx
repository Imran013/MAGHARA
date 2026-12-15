'use client';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';

export interface SortOption {
  value: string;
  label: string;
  href: string;
}

/** Native select; changing it navigates to the server-built URL (focus stays on the control). */
export function SortSelect({
  options,
  current,
  className,
}: {
  options: readonly SortOption[];
  current: string;
  className?: string | undefined;
}) {
  const t = useTranslations('listing');
  const router = useRouter();
  return (
    <div className={className}>
      <label htmlFor="sort">{t('sort')}</label>
      <select
        id="sort"
        value={current}
        onChange={(e) => {
          const hit = options.find((o) => o.value === e.target.value);
          if (hit) router.push(hit.href, { scroll: false });
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
