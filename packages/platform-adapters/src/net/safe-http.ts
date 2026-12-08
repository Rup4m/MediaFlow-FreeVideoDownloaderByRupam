import dns, { type LookupAddress } from 'node:dns';
import http, { type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { isPublicIp } from './ip';

/**
 * Host allowlist entries:
 *  - "archive.org"     exact host
 *  - "*.archive.org"   any subdomain (not the apex)
 *  - "*"               any *public* host (still subject to IP checks)
 */
export type HostPattern = string;

export type SafeHttpErrorCode =
  | 'BAD_URL'
  | 'BAD_PROTOCOL'
  | 'BLOCKED_HOST'
  | 'BLOCKED_IP'
  | 'BLOCKED_PORT'
  | 'TIMEOUT'
  | 'TOO_MANY_REDIRECTS'
  | 'TOO_LARGE'
  | 'BAD_STATUS'
  | 'BAD_RESPONSE'
  | 'ABORTED'
  | 'NETWORK';

export class SafeHttpError extends Error {
  constructor(
    readonly code: SafeHttpErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'SafeHttpError';
  }
}

export function hostMatches(host: string, patterns: readonly HostPattern[]): boolean {
  const h = host.toLowerCase().replace(/\.$/, '');
  return patterns.some((p) => {
    const pattern = p.toLowerCase();
    if (pattern === '*') return true;
    if (pattern.startsWith('*.')) return h.endsWith(pattern.slice(1)) && h.length > pattern.length - 1;
    return h === pattern;
  });
}

export interface SafeRequestOptions {
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
  /** Hosts this request (and every redirect hop) may reach. */
  allowedHosts: readonly HostPattern[];
  maxRedirects?: number;
  /** Max time until response headers arrive. */
  timeoutMs?: number;
  /** Max socket inactivity while streaming the body. */
  idleTimeoutMs?: number;
  signal?: AbortSignal;
}

export interface SafeResponse {
  status: number;
  headers: IncomingHttpHeaders;
  /** Final URL after redirects. */
  url: string;
  body: IncomingMessage;
}

export interface SafeHttpClientOptions {
  userAgent: string;
  defaultTimeoutMs?: number;
  defaultIdleTimeoutMs?: number;
  /** Allow plain http:// (never enabled in production config). */
  allowHttp?: boolean;
}

const REDIRECT_CODES = new Set([301, 302, 303, 307, 308]);

/**
 * DNS lookup used for *every* socket the client opens. Validating here (at
 * connect time) rather than before the request closes the DNS-rebinding gap:
 * the address we check is exactly the address we connect to.
 */
function safeLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
): void {
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err, '');
    const list = addresses as LookupAddress[];
    if (!list.length) return callback(new SafeHttpError('BLOCKED_IP', `No addresses for ${hostname}`), '');
    const bad = list.find((a) => !isPublicIp(a.address));
    if (bad) {
      return callback(new SafeHttpError('BLOCKED_IP', `${hostname} resolves to a non-public address`), '');
    }
    if (options.all) callback(null, list);
    else callback(null, list[0].address, list[0].family);
  });
}

export class SafeHttpClient {
  private readonly userAgent: string;
  private readonly defaultTimeoutMs: number;
  private readonly defaultIdleTimeoutMs: number;
  private readonly allowHttp: boolean;

  constructor(opts: SafeHttpClientOptions) {
    this.userAgent = opts.userAgent;
    this.defaultTimeoutMs = opts.defaultTimeoutMs ?? 15_000;
    this.defaultIdleTimeoutMs = opts.defaultIdleTimeoutMs ?? 30_000;
    this.allowHttp = opts.allowHttp ?? false;
  }

  /** Throws if the URL may not be requested under the given allowlist. */
  assertAllowed(url: URL, allowedHosts: readonly HostPattern[]): void {
    if (url.protocol !== 'https:' && !(this.allowHttp && url.protocol === 'http:')) {
      throw new SafeHttpError('BAD_PROTOCOL', `Protocol ${url.protocol} is not allowed`);
    }
    if (url.username || url.password) throw new SafeHttpError('BAD_URL', 'Credentials in URLs are not allowed');
    if (url.port && url.port !== '443' && url.port !== '80') {
      throw new SafeHttpError('BLOCKED_PORT', `Port ${url.port} is not allowed`);
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host)) {
      // IP literals bypass DNS lookup entirely, so check them here.
      if (!isPublicIp(host)) throw new SafeHttpError('BLOCKED_IP', 'Requests to private addresses are blocked');
      if (!allowedHosts.includes('*')) throw new SafeHttpError('BLOCKED_HOST', `Host ${host} is not allowed`);
      return;
    }
    if (!hostMatches(host, allowedHosts)) {
      throw new SafeHttpError('BLOCKED_HOST', `Host ${host} is not on the allowlist for this source`);
    }
  }

  async request(rawUrl: string, opts: SafeRequestOptions): Promise<SafeResponse> {
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      throw new SafeHttpError('BAD_URL', 'Invalid URL');
    }
    const maxRedirects = opts.maxRedirects ?? 5;
    let method = opts.method ?? 'GET';
    for (let hop = 0; ; hop++) {
      this.assertAllowed(url, opts.allowedHosts);
      const res = await this.once(url, method, opts);
      const status = res.statusCode ?? 0;
      if (REDIRECT_CODES.has(status) && res.headers.location) {
        res.resume(); // discard redirect body
        if (hop >= maxRedirects) throw new SafeHttpError('TOO_MANY_REDIRECTS', 'Too many redirects');
        url = new URL(res.headers.location, url);
        if (status === 303) method = 'GET';
        continue;
      }
      return { status, headers: res.headers, url: url.toString(), body: res };
    }
  }

  private once(url: URL, method: string, opts: SafeRequestOptions): Promise<IncomingMessage> {
    if (opts.signal?.aborted) return Promise.reject(new SafeHttpError('ABORTED', 'Request aborted'));
    return new Promise((resolve, reject) => {
      const mod = url.protocol === 'http:' ? http : https;
      const timeoutMs = opts.timeoutMs ?? this.defaultTimeoutMs;
      const req = mod.request(
        url,
        {
          method,
          headers: { 'user-agent': this.userAgent, accept: '*/*', ...opts.headers },
          lookup: safeLookup as unknown as typeof dns.lookup,
          timeout: opts.idleTimeoutMs ?? this.defaultIdleTimeoutMs,
          signal: opts.signal,
        },
        (res) => {
          clearTimeout(headerTimer);
          resolve(res);
        },
      );
      const headerTimer = setTimeout(
        () => req.destroy(new SafeHttpError('TIMEOUT', `Timed out after ${timeoutMs} ms`)),
        timeoutMs,
      );
      req.on('timeout', () => req.destroy(new SafeHttpError('TIMEOUT', 'Connection idle timeout')));
      req.on('error', (err) => {
        clearTimeout(headerTimer);
        reject(toSafeError(err));
      });
      req.end();
    });
  }

  /**
   * GET + parse JSON with a body-size cap. Non-2xx responses throw BAD_STATUS.
   * Idempotent, so transient TIMEOUT/NETWORK failures are retried (default once).
   */
  async getJson<T>(url: string, opts: SafeRequestOptions & { maxBytes?: number; retries?: number }): Promise<T> {
    const retries = opts.retries ?? 1;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.getJsonOnce<T>(url, opts);
      } catch (err) {
        const transient = err instanceof SafeHttpError && (err.code === 'TIMEOUT' || err.code === 'NETWORK');
        if (!transient || attempt >= retries || opts.signal?.aborted) throw err;
      }
    }
  }

  private async getJsonOnce<T>(url: string, opts: SafeRequestOptions & { maxBytes?: number }): Promise<T> {
    const res = await this.request(url, {
      ...opts,
      headers: { accept: 'application/json', ...opts.headers },
    });
    const text = await readBody(res.body, opts.maxBytes ?? 5 * 1024 * 1024);
    if (res.status < 200 || res.status >= 300) {
      throw new SafeHttpError('BAD_STATUS', `Upstream responded with HTTP ${res.status}`, res.status);
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new SafeHttpError('BAD_RESPONSE', 'Upstream returned invalid JSON');
    }
  }

  /** HEAD request returning status/headers only. */
  async head(url: string, opts: SafeRequestOptions): Promise<{ status: number; headers: IncomingHttpHeaders; url: string }> {
    const res = await this.request(url, { ...opts, method: 'HEAD' });
    res.body.resume();
    return { status: res.status, headers: res.headers, url: res.url };
  }
}

export async function readBody(stream: IncomingMessage, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    total += (chunk as Buffer).length;
    if (total > maxBytes) {
      stream.destroy();
      throw new SafeHttpError('TOO_LARGE', 'Upstream response too large');
    }
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function toSafeError(err: unknown): SafeHttpError {
  if (err instanceof SafeHttpError) return err;
  const e = err as NodeJS.ErrnoException;
  if (e?.name === 'AbortError') return new SafeHttpError('ABORTED', 'Request aborted');
  return new SafeHttpError('NETWORK', `Network error: ${e?.code ?? e?.message ?? 'unknown'}`);
}

export function headerNumber(headers: IncomingHttpHeaders, name: string): number | undefined {
  const raw = headers[name.toLowerCase()];
  const v = Array.isArray(raw) ? raw[0] : raw;
  if (v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
