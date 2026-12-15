import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MobileMenu } from '@/components/layout/MobileMenu';

describe('MobileMenu', () => {
  it('mirrors aria-expanded and closes on Escape, returning focus to the button', () => {
    render(
      <MobileMenu openLabel="Menyu" closeLabel="Bağla" navLabel="Əsas">
        <button type="button">X</button>
      </MobileMenu>,
    );
    const button = screen.getByRole('button', { name: 'Menyu' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Bağla' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    screen.getByRole('button', { name: 'X' }).focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    const closed = screen.getByRole('button', { name: 'Menyu' });
    expect(closed.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(closed);
  });
});
