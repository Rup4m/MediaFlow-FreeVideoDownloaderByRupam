import type { DownloadCapability } from '@mediaflow/shared';
import { PlatformError } from '../adapter';
import { SafeHttpError } from '../net/safe-http';

/** Map low-level HTTP failures to safe, user-presentable platform errors. */
export function mapUpstreamError(err: unknown, platformName: string): never {
  if (err instanceof PlatformError) throw err;
  if (err instanceof SafeHttpError) {
    if (err.code === 'BAD_STATUS') {
      if (err.status === 404) throw new PlatformError('NOT_FOUND', `${platformName} could not find this media. Check the link.`, 404);
      if (err.status === 401 || err.status === 403) {
        throw new PlatformError(
          'PRIVATE_OR_RESTRICTED',
          `This ${platformName} media is private, restricted, or not available to third-party apps.`,
          403,
        );
      }
      if (err.status === 429) throw new PlatformError('UPSTREAM_ERROR', `${platformName} is rate-limiting requests. Try again shortly.`, 503);
    }
    if (err.code === 'TIMEOUT') throw new PlatformError('UPSTREAM_ERROR', `${platformName} took too long to respond.`, 504);
    throw new PlatformError('UPSTREAM_ERROR', `Could not reach ${platformName} right now.`, 502);
  }
  throw new PlatformError('UPSTREAM_ERROR', `Unexpected error while contacting ${platformName}.`, 502);
}

export function metadataOnly(summary: string): DownloadCapability {
  return { status: 'metadata-only', metadata: true, video: false, audio: false, summary };
}

export function unsupported(summary: string, metadata = false): DownloadCapability {
  return { status: 'unsupported', metadata, video: false, audio: false, summary };
}

export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

export function stripHtml(s: string): string {
  return decodeEntities(s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

export function positiveNumber(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}
