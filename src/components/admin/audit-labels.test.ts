import { describe, expect, it } from 'vitest';
import { auditActionLabel, auditActionMessageKey, KNOWN_AUDIT_ACTIONS } from './audit-labels';

describe('audit action labels', () => {
  it('maps known codes to message keys without dots', () => {
    expect(auditActionMessageKey('staff.user.disabled')).toBe('staff_user_disabled');
    expect(auditActionMessageKey('auth.staff.recovery_code.used')).toBe(
      'auth_staff_recovery_code_used',
    );
  });

  it('returns null for unknown codes so the raw code is shown', () => {
    expect(auditActionMessageKey('staff.user.teleported')).toBeNull();
    expect(auditActionLabel('staff.user.teleported', () => 'SHOULD NOT BE USED')).toBe(
      'staff.user.teleported',
    );
  });

  it('translates known codes through the supplied translator', () => {
    const seen: string[] = [];
    const label = auditActionLabel('auth.staff.logout', (key) => {
      seen.push(key);
      return 'Çıxış';
    });
    expect(label).toBe('Çıxış');
    expect(seen).toEqual(['auth_staff_logout']);
  });

  it('keeps the known list free of duplicates', () => {
    expect(new Set(KNOWN_AUDIT_ACTIONS).size).toBe(KNOWN_AUDIT_ACTIONS.length);
  });
});
