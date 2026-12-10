import { describe, expect, it } from 'vitest';
import {
  effectiveDeadline,
  safeNextPath,
  SESSION_WARNING_LEAD_MS,
  sessionPhase,
} from './session-timing';

describe('sessionPhase', () => {
  const deadline = 1_000_000;

  it('is ok until the warning lead time starts', () => {
    expect(sessionPhase(deadline - SESSION_WARNING_LEAD_MS - 1, deadline)).toBe('ok');
  });

  it('warns at and inside the lead time', () => {
    expect(sessionPhase(deadline - SESSION_WARNING_LEAD_MS, deadline)).toBe('warning');
    expect(sessionPhase(deadline - 1, deadline)).toBe('warning');
  });

  it('is expired from the deadline on', () => {
    expect(sessionPhase(deadline, deadline)).toBe('expired');
    expect(sessionPhase(deadline + 5000, deadline)).toBe('expired');
  });
});

describe('effectiveDeadline', () => {
  it('uses the earlier of idle expiry and absolute limit', () => {
    const idle = '2026-12-10T10:30:00.000Z';
    const absolute = '2026-12-10T10:20:00.000Z';
    expect(effectiveDeadline(idle, absolute)).toBe(Date.parse(absolute));
    expect(effectiveDeadline(absolute, idle)).toBe(Date.parse(absolute));
  });

  it('returns null for invalid timestamps', () => {
    expect(effectiveDeadline('not-a-date', '2026-12-10T10:20:00.000Z')).toBeNull();
  });
});

describe('safeNextPath', () => {
  it('keeps plain admin paths and queries', () => {
    expect(safeNextPath('/admin')).toBe('/admin');
    expect(safeNextPath('/admin/audit?actorQ=ali')).toBe('/admin/audit?actorQ=ali');
  });

  it('falls back to /admin for anything else', () => {
    for (const value of [
      null,
      undefined,
      '',
      'https://evil.example/admin',
      '//evil.example/admin',
      '/\\evil.example',
      '/administrator',
      '/shop',
      '/admin\r\nSet-Cookie: x',
      `/admin/${'a'.repeat(600)}`,
    ]) {
      expect(safeNextPath(value)).toBe('/admin');
    }
  });
});
