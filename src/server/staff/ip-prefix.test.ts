import { describe, expect, it } from 'vitest';
import { ipPrefix } from './tokens';

describe('ipPrefix', () => {
  it('truncates IPv4 to /24', () => {
    expect(ipPrefix('203.0.113.77')).toBe('203.0.113.0/24');
  });
  it('expands compressed IPv6 before truncating to /48', () => {
    expect(ipPrefix('2001:db8::1')).toBe('2001:db8:0::/48');
    expect(ipPrefix('2001:db8:1:2:3:4:5:6')).toBe('2001:db8:1::/48');
    expect(ipPrefix('::1')).toBe('0:0:0::/48');
    expect(ipPrefix('::')).toBe('0:0:0::/48');
    expect(ipPrefix('fe80::')).toBe('fe80:0:0::/48');
    expect(ipPrefix('1::')).toBe('1:0:0::/48');
    expect(ipPrefix('2001:DB8:0:0:0:0:0:1')).toBe('2001:db8:0::/48');
  });
  it('treats IPv4-mapped IPv6 as IPv4 and rejects garbage', () => {
    expect(ipPrefix('::ffff:203.0.113.5')).toBe('203.0.113.0/24');
    expect(ipPrefix('not-an-ip')).toBeNull();
    expect(ipPrefix('1:2:3')).toBeNull();
    expect(ipPrefix('1::2::3')).toBeNull();
    expect(ipPrefix(undefined)).toBeNull();
  });
});
