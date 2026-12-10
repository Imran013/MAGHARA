// Pure helper: turns text into an SVG path (one `M…h…v…h…z` run per dark row segment) plus the
// viewBox size including the quiet zone. Runs entirely in the browser; the text never leaves the page.
import qrcode from 'qrcode-generator';

export interface QrPath {
  /** Side length of the square viewBox, in modules, including the quiet zone on every side. */
  viewBox: number;
  /** SVG path data for the dark modules. */
  d: string;
}

/** Quiet zone width in modules; the QR spec asks for at least 4. */
export const QR_QUIET_ZONE = 4;

export function qrModulePath(text: string, margin: number = QR_QUIET_ZONE): QrPath {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const count = qr.getModuleCount();
  const parts: string[] = [];
  for (let row = 0; row < count; row += 1) {
    let col = 0;
    while (col < count) {
      if (!qr.isDark(row, col)) {
        col += 1;
        continue;
      }
      const start = col;
      while (col < count && qr.isDark(row, col)) col += 1;
      parts.push(`M${start + margin} ${row + margin}h${col - start}v1h-${col - start}z`);
    }
  }
  return { viewBox: count + margin * 2, d: parts.join('') };
}
