import { describe, expect, it } from 'vitest';
import { isPublicIp } from '../net/ip';
import { SafeHttpClient, SafeHttpError, hostMatches } from '../net/safe-http';
import { createDefaultRegistry, parseUserUrl } from '../registry';
import { PlatformError } from '../adapter';

describe('isPublicIp', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:7f00:1',
    '64:ff9b::a00:1',
    '2001:db8::1',
    'ff02::1',
    'not-an-ip',
  ])('blocks %s', (ip) => expect(isPublicIp(ip)).toBe(false));

  it.each(['8.8.8.8', '1.1.1.1', '207.241.224.2', '2606:4700:4700::1111', '::ffff:8.8.8.8', '172.32.0.1'])('allows %s', (ip) =>
    expect(isPublicIp(ip)).toBe(true),
  );
});

describe('hostMatches', () => {
  it('handles exact, wildcard and any', () => {
    expect(hostMatches('archive.org', ['archive.org'])).toBe(true);
    expect(hostMatches('ia800.us.archive.org', ['*.archive.org'])).toBe(true);
    expect(hostMatches('archive.org', ['*.archive.org'])).toBe(false);
    expect(hostMatches('evilarchive.org', ['*.archive.org'])).toBe(false);
    expect(hostMatches('archive.org.evil.com', ['archive.org', '*.archive.org'])).toBe(false);
    expect(hostMatches('anything.com', ['*'])).toBe(true);
  });
});

describe('SafeHttpClient guards', () => {
  const client = new SafeHttpClient({ userAgent: 'test' });
  const blocked = async (url: string, hosts = ['*']) => {
    try {
      await client.request(url, { allowedHosts: hosts, timeoutMs: 3000 });
      return 'allowed';
    } catch (e) {
      return (e as SafeHttpError).code;
    }
  };

  it('blocks loopback, private and metadata addresses (literal and via DNS)', async () => {
    expect(await blocked('https://127.0.0.1/x')).toBe('BLOCKED_IP');
    expect(await blocked('https://[::1]/x')).toBe('BLOCKED_IP');
    expect(await blocked('https://169.254.169.254/latest/meta-data')).toBe('BLOCKED_IP');
    expect(await blocked('https://10.0.0.5/')).toBe('BLOCKED_IP');
    expect(await blocked('https://localhost/')).toBe('BLOCKED_IP'); // resolved at connect time
  });

  it('blocks non-https, odd ports, credentials and off-allowlist hosts', async () => {
    expect(await blocked('http://example.com/')).toBe('BAD_PROTOCOL');
    expect(await blocked('file:///etc/passwd')).toBe('BAD_PROTOCOL');
    expect(await blocked('https://example.com:8443/')).toBe('BLOCKED_PORT');
    expect(await blocked('https://user:pw@example.com/')).toBe('BAD_URL');
    expect(await blocked('https://example.com/', ['archive.org'])).toBe('BLOCKED_HOST');
  });
});

describe('parseUserUrl / detect', () => {
  const registry = createDefaultRegistry({ enableDirectMedia: true });
  const code = (fn: () => unknown) => {
    try {
      fn();
      return 'ok';
    } catch (e) {
      return (e as PlatformError).code;
    }
  };

  it('adds https to bare links and rejects junk', () => {
    expect(parseUserUrl('archive.org/details/x').toString()).toBe('https://archive.org/details/x');
    expect(code(() => parseUserUrl(''))).toBe('INVALID_URL');
    expect(code(() => parseUserUrl('javascript:alert(1)'))).toBe('INVALID_URL');
    expect(code(() => parseUserUrl('ftp://example.com/a.mp4'))).toBe('INVALID_URL');
    expect(code(() => parseUserUrl('https://a b.com'))).toBe('INVALID_URL');
    expect(code(() => parseUserUrl(`https://x.com/${'a'.repeat(3000)}`))).toBe('INVALID_URL');
  });

  it('rejects unknown hosts and non-media direct links', () => {
    expect(code(() => registry.detect('https://example.com/page.html'))).toBe('UNSUPPORTED_URL');
    expect(code(() => registry.detect('https://youtube.com/feed/trending'))).toBe('INVALID_URL');
  });

  it('routes direct media last and only when enabled', () => {
    expect(registry.detect('https://example.com/a/clip.mp4').adapter.id).toBe('direct');
    const off = createDefaultRegistry({ enableDirectMedia: false });
    expect(code(() => off.detect('https://example.com/a/clip.mp4'))).toBe('UNSUPPORTED_URL');
    // A platform URL that happens to end in .mp4 still goes to the platform adapter
    expect(registry.detect('https://archive.org/download/item/file.mp4').adapter.id).toBe('internet-archive');
  });
});
