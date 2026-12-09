import 'server-only';
import { BlockList, isIP } from 'node:net';

function normalize(ip: string | undefined): string | undefined {
  if (ip === undefined) return undefined;
  const t = ip.trim();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(t);
  const candidate = mapped?.[1] ?? t;
  return isIP(candidate) === 0 ? undefined : candidate;
}

const lists = new Map<string, BlockList>();
function trustList(cidrs: readonly string[]): BlockList {
  const key = cidrs.join(',');
  let list = lists.get(key);
  if (!list) {
    list = new BlockList();
    for (const cidr of cidrs) {
      const [addr = '', prefix = ''] = cidr.split('/');
      list.addSubnet(addr, Number(prefix), isIP(addr) === 4 ? 'ipv4' : 'ipv6');
    }
    lists.set(key, list);
  }
  return list;
}

function isTrusted(ip: string, cidrs: readonly string[]): boolean {
  return trustList(cidrs).check(ip, isIP(ip) === 4 ? 'ipv4' : 'ipv6');
}

/**
 * SEC-12. `X-Forwarded-For` is honoured only when the TCP peer is in `TRUSTED_PROXY_CIDRS`
 * (entries are then walked right to left, skipping trusted proxies; the first untrusted address is
 * the client). With no trusted CIDRs the header is ignored. If the peer is unknown (Next route
 * handlers expose no socket) but trusted CIDRs are configured, the deployment guarantee applies:
 * the app is reachable only through the trusted proxy, which overwrites the header.
 */
export function resolveClientIp(input: {
  peer?: string | undefined;
  forwardedFor?: string | null | undefined;
  trustedCidrs: readonly string[];
}): string | undefined {
  const peer = normalize(input.peer);
  if (input.trustedCidrs.length === 0) return peer;
  if (peer !== undefined && !isTrusted(peer, input.trustedCidrs)) return peer;
  const entries = (input.forwardedFor ?? '')
    .split(',')
    .map((e) => e.trim())
    .filter((e) => e !== '');
  for (const raw of entries.reverse()) {
    const ip = normalize(raw);
    if (ip === undefined) return peer; // malformed entry: do not trust the chain
    if (!isTrusted(ip, input.trustedCidrs)) return ip;
  }
  return peer;
}
