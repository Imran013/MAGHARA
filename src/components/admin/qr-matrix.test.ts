import qrcode from 'qrcode-generator';
import { describe, expect, it } from 'vitest';
import { QR_QUIET_ZONE, qrModulePath } from './qr-matrix';

const URI = 'otpauth://totp/MAGHARA:staff%40example.test?secret=JBSWY3DPEHPK3PXP&issuer=MAGHARA';

/** Sums the dark-module count from the path runs (`M x y h w v1 h-w z`). */
function darkFromPath(d: string): { area: number; cells: Set<string> } {
  const cells = new Set<string>();
  for (const run of d.split('z').filter(Boolean)) {
    const [, x, y, w] = /^M(\d+) (\d+)h(\d+)/.exec(run) ?? [];
    for (let i = 0; i < Number(w); i += 1) cells.add(`${Number(x) + i},${y}`);
  }
  return { area: cells.size, cells };
}

describe('qrModulePath', () => {
  it('matches the module matrix cell for cell and keeps the quiet zone light', () => {
    const { viewBox, d } = qrModulePath(URI);
    const qr = qrcode(0, 'M');
    qr.addData(URI, 'Byte');
    qr.make();
    const count = qr.getModuleCount();
    expect(viewBox).toBe(count + QR_QUIET_ZONE * 2);

    const { cells } = darkFromPath(d);
    let expected = 0;
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        const dark = qr.isDark(row, col);
        if (dark) expected += 1;
        const key = `${col + QR_QUIET_ZONE},${row + QR_QUIET_ZONE}`;
        expect(cells.has(key)).toBe(dark);
      }
    }
    expect(cells.size).toBe(expected);
    for (const key of cells) {
      const [x, y] = key.split(',').map(Number);
      expect(x).toBeGreaterThanOrEqual(QR_QUIET_ZONE);
      expect(y).toBeGreaterThanOrEqual(QR_QUIET_ZONE);
      expect(x).toBeLessThan(viewBox - QR_QUIET_ZONE);
      expect(y).toBeLessThan(viewBox - QR_QUIET_ZONE);
    }
  });

  it('is deterministic for the same input', () => {
    expect(qrModulePath(URI)).toEqual(qrModulePath(URI));
  });

  it('produces a different symbol for a different URI', () => {
    expect(qrModulePath(URI).d).not.toBe(qrModulePath(`${URI}&period=60`).d);
  });

  it('honours a custom margin', () => {
    const { viewBox } = qrModulePath('abc', 2);
    const { viewBox: standard } = qrModulePath('abc');
    expect(viewBox).toBe(standard - QR_QUIET_ZONE * 2 + 4);
  });
});
