import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { CategoryDto } from '@/contracts/catalog-taxonomy';
import { CategoryTree, type CategoryTreeProps } from '@/components/admin/catalog/CategoryTree';
import { buildTree } from '@/components/admin/catalog/category-tree';
import { renderAz } from '../../helpers/components';

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

function cat(
  id: string,
  parentId: string | null,
  position: number,
  name: string,
  extra = {},
): CategoryDto {
  return {
    id,
    parentId,
    position,
    status: 'published',
    ageRestricted: false,
    restrictedSalesEnabled: false,
    effective: { isRestricted: false, salesEnabled: false },
    productCount: 2,
    translations: {
      az: { name, slug: id, description: null, seoTitle: null, seoDescription: null },
      en: null,
    },
    version: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...extra,
  };
}

const list = [
  cat('a', null, 0, 'Alfa', {
    ageRestricted: true,
    effective: { isRestricted: true, salesEnabled: false },
  }),
  cat('b', null, 1, 'Beta', { status: 'draft' }),
  cat('a1', 'a', 0, 'Alfa bir', { effective: { isRestricted: true, salesEnabled: false } }),
];

function setup(props: Partial<CategoryTreeProps> = {}) {
  const fns = {
    onToggle: vi.fn(),
    onStage: vi.fn(),
    onEdit: vi.fn(),
    onAddChild: vi.fn(),
    onDelete: vi.fn(),
  };
  renderAz(
    <CategoryTree
      nodes={buildTree(list)}
      expanded={new Set(['a'])}
      visible={null}
      selectedId={null}
      canWrite
      reorderMode={false}
      staged={null}
      hrefFor={(id) => `/admin/kateqoriyalar?category=${id}`}
      onLinkClick={() => () => {}}
      {...fns}
      {...props}
    />,
  );
  return fns;
}

describe('CategoryTree', () => {
  it('renders nested rows, status and restriction chips (direct and inherited)', () => {
    setup();
    expect(screen.getByRole('link', { name: 'Alfa bir' })).not.toBeNull();
    expect(screen.getAllByText('Dərc olunub').length).toBe(2);
    expect(screen.getByText('Qaralama')).not.toBeNull();
    expect(screen.getByText('Yaş məhdudiyyəti')).not.toBeNull();
    expect(screen.getByText('Yaş məhdudiyyəti (irsi)')).not.toBeNull();
  });

  it('hides children of a collapsed node and exposes aria-expanded', () => {
    setup({ expanded: new Set() });
    expect(screen.queryByRole('link', { name: 'Alfa bir' })).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Alfa alt kateqoriyalarını göstər' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('Up/Down exist only in reorder mode and stage a new sibling order', async () => {
    const user = userEvent.setup();
    const { onStage } = setup({ reorderMode: true });
    expect(
      screen.getByRole('button', { name: 'Alfa: yuxarı apar' }).getAttribute('aria-disabled'),
    ).toBe('true');
    await user.click(screen.getByRole('button', { name: 'Alfa: aşağı apar' }));
    expect(onStage).toHaveBeenCalledWith(null, ['b', 'a'], 'a');
  });

  it('has no reorder buttons outside reorder mode', () => {
    setup();
    expect(screen.queryByRole('button', { name: /yuxarı apar/ })).toBeNull();
  });

  it('Alt+ArrowDown moves the focused row', () => {
    const { onStage } = setup({ reorderMode: true });
    fireEvent.keyDown(screen.getByRole('link', { name: 'Alfa' }), {
      key: 'ArrowDown',
      altKey: true,
    });
    expect(onStage).toHaveBeenCalledWith(null, ['b', 'a'], 'a');
  });

  it('read-only mode shows no menu and no reorder buttons', () => {
    setup({ canWrite: false, reorderMode: true });
    expect(screen.queryByRole('button', { name: /əməliyyatlar/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /apar/ })).toBeNull();
  });

  it('row menu opens with keyboard, moves with arrows and closes with Escape', async () => {
    const user = userEvent.setup();
    const { onAddChild } = setup();
    const button = screen.getByRole('button', { name: 'Beta: əməliyyatlar' });
    await user.click(button);
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual([
      'Redaktə et',
      'Alt kateqoriya əlavə et',
      'Sil',
    ]);
    expect(document.activeElement).toBe(items[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(items[1]);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
    await user.click(button);
    await user.click(screen.getByRole('menuitem', { name: 'Alt kateqoriya əlavə et' }));
    expect(onAddChild).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
  });

  it('locks names and menus while an order is staged', () => {
    setup({ reorderMode: true, staged: { parentId: null, order: ['b', 'a'] } });
    expect((screen.getByRole('button', { name: 'Alfa' }) as HTMLButtonElement).disabled).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Alfa: əməliyyatlar' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    // The staged order is what renders.
    const names = screen
      .getAllByRole('button', { name: /^(Alfa|Beta)$/ })
      .map((b) => b.textContent);
    expect(names).toEqual(['Beta', 'Alfa']);
  });
});
