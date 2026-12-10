import { describe, expect, it } from 'vitest';
import { renderAz } from '../../helpers/components';
import { QrCode } from '@/components/admin/QrCode';

const OTP_URI =
  'otpauth://totp/MAGHARA:staff@magara.example?secret=JBSWY3DPEHPK3PXP&issuer=MAGHARA';

describe('QrCode', () => {
  it('renders an svg image with the given accessible name', () => {
    renderAz(<QrCode value={OTP_URI} label="Doğrulama QR kodu" />);
    const image = document.querySelector('svg');
    expect(image).not.toBeNull();
    expect(image?.getAttribute('role')).toBe('img');
    expect(image?.getAttribute('aria-label')).toBe('Doğrulama QR kodu');
    expect(image?.querySelector('path')?.getAttribute('d')).toMatch(/^M/);
  });

  it('renders nothing when the text cannot be encoded', () => {
    const { container } = renderAz(<QrCode value={'x'.repeat(5000)} label="QR" />);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.innerHTML).toBe('');
  });
});
