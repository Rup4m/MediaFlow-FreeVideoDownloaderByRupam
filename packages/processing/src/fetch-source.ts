import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { headerNumber, SafeHttpClient, SafeHttpError, type HostPattern } from '@mediaflow/platform-adapters';
import { CancelledError, ProcessingError } from './ffmpeg';

const ACCEPTED_TYPES = [/^video\//, /^audio\//, /^application\/(octet-stream|ogg|x-matroska|mp4)$/, /^binary\/octet-stream$/];

export interface FetchSourceOptions {
  allowedHosts: readonly HostPattern[];
  maxBytes: number;
  signal?: AbortSignal;
  /** Called as bytes arrive; total is undefined if the server sent no length. */
  onBytes?: (received: number, total: number | undefined) => void;
}

/**
 * Stream an authorized source URL to a local temp file through the SSRF-safe
 * client. Enforces: allowlisted hosts on every redirect, media MIME types,
 * a byte cap (checked against Content-Length up front AND while streaming).
 */
export async function fetchSourceToFile(http: SafeHttpClient, url: string, dest: string, opts: FetchSourceOptions): Promise<number> {
  // Respect upstream rate limits: on 429/503 wait for Retry-After (capped) and try again.
  for (let attempt = 1; ; attempt++) {
    const res = await openSource(http, url, opts);
    if ((res.status === 429 || res.status === 503) && attempt < 5) {
      res.body.destroy();
      const retryAfter = Number(res.headers['retry-after']);
      const waitMs = Math.min(30_000, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 4000 * attempt);
      await sleep(waitMs, opts.signal);
      continue;
    }
    return receive(res, dest, opts);
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new CancelledError());
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(new CancelledError())), { once: true });
  });
}

async function openSource(http: SafeHttpClient, url: string, opts: FetchSourceOptions) {
  let res;
  try {
    res = await http.request(url, {
      allowedHosts: opts.allowedHosts,
      signal: opts.signal,
      timeoutMs: 30_000,
      idleTimeoutMs: 60_000,
      maxRedirects: 8,
    });
  } catch (err) {
    if (err instanceof SafeHttpError && err.code === 'ABORTED') throw new CancelledError();
    if (err instanceof SafeHttpError && (err.code === 'BLOCKED_HOST' || err.code === 'BLOCKED_IP')) {
      throw new ProcessingError(err.message, 'The source redirected to a location that is not allowed.');
    }
    throw new ProcessingError(String(err), 'Could not retrieve the media from its source.');
  }
  return res;
}

async function receive(res: Awaited<ReturnType<SafeHttpClient['request']>>, dest: string, opts: FetchSourceOptions): Promise<number> {
  if (res.status === 429 || res.status === 503) {
    res.body.destroy();
    throw new ProcessingError(`HTTP ${res.status}`, 'The source is rate-limiting downloads right now. Please retry in a minute.');
  }
  if (res.status === 401 || res.status === 403) {
    res.body.destroy();
    throw new ProcessingError(`HTTP ${res.status}`, 'The source refused access to this media (it may be restricted).');
  }
  if (res.status === 404 || res.status === 410) {
    res.body.destroy();
    throw new ProcessingError(`HTTP ${res.status}`, 'The media file no longer exists at the source. Try analyzing the link again.');
  }
  if (res.status < 200 || res.status >= 300) {
    res.body.destroy();
    throw new ProcessingError(`HTTP ${res.status}`, `The source responded with an error (HTTP ${res.status}).`);
  }

  const ctype = String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (ctype && !ACCEPTED_TYPES.some((re) => re.test(ctype))) {
    res.body.destroy();
    throw new ProcessingError(`Unexpected content-type ${ctype}`, `The source returned "${ctype}" instead of a media file.`);
  }

  const total = headerNumber(res.headers, 'content-length');
  if (total !== undefined && total > opts.maxBytes) {
    res.body.destroy();
    throw new ProcessingError('Too large', "This file is larger than the server's processing limit.");
  }

  let received = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      received += chunk.length;
      if (received > opts.maxBytes) return cb(new ProcessingError('Too large', "This file is larger than the server's processing limit."));
      opts.onBytes?.(received, total);
      cb(null, chunk);
    },
  });

  try {
    await pipeline(res.body, meter, createWriteStream(dest), { signal: opts.signal });
  } catch (err) {
    if (opts.signal?.aborted) throw new CancelledError();
    if (err instanceof ProcessingError) throw err;
    throw new ProcessingError(String(err), 'The transfer from the source was interrupted.');
  }
  if (total !== undefined && received !== total) {
    throw new ProcessingError(`Short read ${received}/${total}`, 'The transfer from the source was incomplete.');
  }
  return received;
}
