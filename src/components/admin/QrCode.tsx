'use client';
import { useMemo } from 'react';
import { qrModulePath } from './qr-matrix';
import styles from './QrCode.module.css';

/**
 * Renders text as an inline SVG QR code. Light surface and quiet zone are built in so scanners work
 * in dark themes. Returns null when the text cannot be encoded; the caller keeps the manual key.
 */
export function QrCode({ value, label }: { value: string; label: string }) {
  const qr = useMemo(() => {
    try {
      return qrModulePath(value);
    } catch {
      return null;
    }
  }, [value]);
  if (qr === null) return null;
  return (
    <svg
      className={styles.qr}
      role="img"
      aria-label={label}
      viewBox={`0 0 ${qr.viewBox} ${qr.viewBox}`}
      shapeRendering="crispEdges"
      focusable="false"
    >
      <rect width={qr.viewBox} height={qr.viewBox} fill="#ffffff" />
      <path d={qr.d} fill="#000000" />
    </svg>
  );
}
