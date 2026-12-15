import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderAz } from '../../helpers/components';
import { ReorderList } from '@/components/admin/catalog/ReorderList';

const items = ['Qırmızı', 'Mavi', 'Yaşıl'].map((label) => ({
  id: label,
  label,
  content: <span>{label}</span>,
}));

function names(): string[] {
  return screen.getAllByRole('listitem').map((li) => li.textContent?.replace(/[↑↓]/g, '') ?? '');
}

describe('ReorderList', () => {
  it('moves by buttons, keeps focus, announces and saves the staged order once', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn().mockResolvedValue(true);
    renderAz(<ReorderList items={items} label="Seçimlər" canReorder onSave={onSave} />);

    const down = screen.getByRole('button', { name: 'Qırmızı: aşağı apar' });
    await user.click(down);
    expect(names()).toEqual(['Mavi', 'Qırmızı', 'Yaşıl']);
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Qırmızı: aşağı apar' }),
    );
    expect(screen.getByText('Qırmızı 2-ci yerə keçirildi (cəmi 3).')).not.toBeNull();
    expect(screen.getByText('Sıralama dəyişdirildi, hələ saxlanılmayıb.')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Sıranı saxla' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith(['Mavi', 'Qırmızı', 'Yaşıl']);
  });

  it('keeps first Up and last Down focusable but inert (aria-disabled)', async () => {
    const user = userEvent.setup();
    renderAz(<ReorderList items={items} label="Seçimlər" canReorder onSave={vi.fn()} />);
    const up = screen.getByRole('button', { name: 'Qırmızı: yuxarı apar' });
    expect(up.getAttribute('aria-disabled')).toBe('true');
    await user.click(up);
    expect(names()).toEqual(['Qırmızı', 'Mavi', 'Yaşıl']);
    expect(screen.queryByText('Sıranı saxla')).toBeNull();
  });

  it('moves the focused row with Alt+ArrowDown and cancels the staged order', async () => {
    const user = userEvent.setup();
    renderAz(<ReorderList items={items} label="Seçimlər" canReorder onSave={vi.fn()} />);
    screen.getByRole('button', { name: 'Qırmızı: aşağı apar' }).focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(names()).toEqual(['Mavi', 'Qırmızı', 'Yaşıl']);
    await user.click(screen.getByRole('button', { name: 'Ləğv et' }));
    expect(names()).toEqual(['Qırmızı', 'Mavi', 'Yaşıl']);
  });

  it('has no move buttons in read-only mode', () => {
    renderAz(<ReorderList items={items} label="Seçimlər" canReorder={false} onSave={vi.fn()} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
