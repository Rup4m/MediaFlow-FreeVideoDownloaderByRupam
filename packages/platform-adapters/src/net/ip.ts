import { isIP } from 'node:net';

/**
 * Returns true only for globally routable unicast addresses.
 * Everything private, loopback, link-local, multicast, reserved, CGNAT,
 * documentation, benchmarking or IPv4-mapped-private is rejected.
 */
export function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPublicIPv4(address);
  if (version === 6) return isPublicIPv6(address);
  return false;
}

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

const V4_BLOCKED: Array<[string, number]> = [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (incl. cloud metadata 169.254.169.254)
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved + broadcast
];

function isPublicIPv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  for (const [base, bits] of V4_BLOCKED) {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    if ((value & mask) === (ipv4ToInt(base) & mask)) return false;
  }
  return true;
}

function expandIPv6(ip: string): number[] | null {
  let addr = ip.toLowerCase();
  const zone = addr.indexOf('%');
  if (zone >= 0) addr = addr.slice(0, zone);
  // Embedded IPv4 (e.g. ::ffff:10.0.0.1) → convert last 32 bits to two hextets.
  const v4Match = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match) {
    const n = ipv4ToInt(v4Match[1]);
    addr = addr.replace(v4Match[1], `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`);
  }
  const [head, tail] = addr.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail !== undefined && tail !== '' ? tail.split(':') : [];
  const missing = 8 - headParts.length - tailParts.length;
  if (addr.includes('::') ? missing < 0 : missing !== 0) return null;
  const parts = [...headParts, ...Array(addr.includes('::') ? missing : 0).fill('0'), ...tailParts];
  return parts.map((p) => parseInt(p || '0', 16));
}

function isPublicIPv6(ip: string): boolean {
  const h = expandIPv6(ip);
  if (!h || h.length !== 8) return false;
  const allZeroPrefix = h.slice(0, 5).every((x) => x === 0);
  // ::ffff:a.b.c.d (IPv4-mapped) and ::a.b.c.d (IPv4-compatible) → judge as IPv4
  if (allZeroPrefix && (h[5] === 0xffff || h[5] === 0)) {
    if (h[5] === 0 && h[6] === 0 && (h[7] === 0 || h[7] === 1)) return false; // :: and ::1
    const v4 = `${h[6] >> 8}.${h[6] & 0xff}.${h[7] >> 8}.${h[7] & 0xff}`;
    return isPublicIPv4(v4);
  }
  const first = h[0];
  if ((first & 0xfe00) === 0xfc00) return false; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((first & 0xffc0) === 0xfec0) return false; // fec0::/10 site-local (deprecated)
  if ((first & 0xff00) === 0xff00) return false; // multicast
  if (first === 0x2001 && h[1] === 0x0db8) return false; // documentation
  if (first === 0x0064 && h[1] === 0xff9b) return false; // NAT64 (could reach v4 private)
  if (first === 0x2002) return false; // 6to4 (embeds arbitrary v4)
  if (first === 0x2001 && h[1] === 0) return false; // Teredo
  if (first === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return false; // discard-only
  // Only global unicast 2000::/3 is allowed.
  return (first & 0xe000) === 0x2000;
}
