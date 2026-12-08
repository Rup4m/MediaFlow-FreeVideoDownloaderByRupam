import type { DownloadCapability } from '@mediaflow/shared';
import {
  PlatformError,
  type AdapterContext,
  type PlatformAdapter,
  type ResolvedFormat,
  type ResolvedMetadata,
  type UrlValidation,
} from '../adapter';
import { nativeAudio, nativeVideo } from '../formats';
import { headerNumber, SafeHttpError } from '../net/safe-http';
import { mapUpstreamError } from './base';

/**
 * Direct, publicly accessible media files (e.g. https://example.org/talk.mp4).
 *
 * This adapter is OFF unless the operator sets ENABLE_DIRECT_MEDIA=true.
 * Every request goes through SafeHttpClient: public IPs only, ports 80/443,
 * re-validated redirects, timeouts, and the server checks the MIME type.
 */

const MEDIA_EXT: Record<string, { kind: 'video' | 'audio'; mime: string }> = {
  mp4: { kind: 'video', mime: 'video/mp4' },
  m4v: { kind: 'video', mime: 'video/mp4' },
  webm: { kind: 'video', mime: 'video/webm' },
  mov: { kind: 'video', mime: 'video/quicktime' },
  mkv: { kind: 'video', mime: 'video/x-matroska' },
  ogv: { kind: 'video', mime: 'video/ogg' },
  mp3: { kind: 'audio', mime: 'audio/mpeg' },
  m4a: { kind: 'audio', mime: 'audio/mp4' },
  ogg: { kind: 'audio', mime: 'audio/ogg' },
  oga: { kind: 'audio', mime: 'audio/ogg' },
  opus: { kind: 'audio', mime: 'audio/ogg' },
  flac: { kind: 'audio', mime: 'audio/flac' },
  wav: { kind: 'audio', mime: 'audio/wav' },
};

export class DirectMediaAdapter implements PlatformAdapter {
  readonly id = 'direct' as const;
  readonly pageHosts = ['*'];
  readonly fetchHosts = ['*'];

  constructor(private readonly enabled: boolean) {}

  getPlatformName() {
    return 'Direct file';
  }

  private extOf(url: URL): string | undefined {
    const last = url.pathname.split('/').pop() ?? '';
    const ext = last.includes('.') ? last.split('.').pop()!.toLowerCase() : undefined;
    return ext && MEDIA_EXT[ext] ? ext : undefined;
  }

  canHandle(url: URL) {
    return this.enabled && /^https?:$/.test(url.protocol) && this.extOf(url) !== undefined;
  }

  validateUrl(url: URL): UrlValidation {
    if (!this.enabled) return { valid: false, reason: 'Direct file links are disabled on this server.' };
    if (url.protocol !== 'https:') return { valid: false, reason: 'Only https:// file links are accepted.' };
    if (!this.extOf(url)) return { valid: false, reason: 'The link must point to an audio or video file.' };
    url.hash = '';
    return { valid: true, externalId: url.toString(), normalizedUrl: url.toString() };
  }

  getDownloadCapability(): DownloadCapability {
    return this.enabled
      ? {
          status: 'supported',
          metadata: true,
          video: true,
          audio: true,
          summary: 'Publicly accessible audio/video files you have the right to download.',
        }
      : { status: 'unsupported', metadata: false, video: false, audio: false, summary: 'Direct file links are disabled on this server.' };
  }

  getPlatformLimitations() {
    return [
      'Only files reachable without logging in are accepted. You are responsible for having the right to download them.',
      'Codec details are unknown until the file is processed.',
    ];
  }

  async getMediaMetadata(url: URL, ctx: AdapterContext): Promise<ResolvedMetadata> {
    const v = this.validateUrl(url);
    if (!v.valid) throw new PlatformError('INVALID_URL', v.reason!);
    let status: number;
    let headers: import('node:http').IncomingHttpHeaders;
    let finalUrl: string;
    try {
      ({ status, headers, url: finalUrl } = await ctx.http.head(v.normalizedUrl!, { allowedHosts: this.fetchHosts, signal: ctx.signal }));
      if (status === 405 || status === 501) {
        // Some servers reject HEAD — ask for one byte instead.
        const r = await ctx.http.request(v.normalizedUrl!, {
          allowedHosts: this.fetchHosts,
          signal: ctx.signal,
          headers: { range: 'bytes=0-0' },
        });
        r.body.destroy();
        ({ status, headers, url: finalUrl } = r);
      }
    } catch (err) {
      if (err instanceof SafeHttpError && (err.code === 'BLOCKED_IP' || err.code === 'BLOCKED_PORT' || err.code === 'BAD_PROTOCOL')) {
        throw new PlatformError('NOT_PERMITTED', 'That address is not allowed.', 400);
      }
      mapUpstreamError(err, 'the file host');
    }
    if (status === 401 || status === 403) {
      throw new PlatformError('PRIVATE_OR_RESTRICTED', 'That file requires authentication, which MediaFlow does not bypass.', 403);
    }
    if (status === 404 || status === 410) throw new PlatformError('NOT_FOUND', 'That file was not found.', 404);
    if (status < 200 || status >= 300) throw new PlatformError('UPSTREAM_ERROR', `The file host responded with HTTP ${status}.`, 502);

    const ctype = String(headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const ext = this.extOf(new URL(finalUrl)) ?? this.extOf(url)!;
    const expected = MEDIA_EXT[ext];
    // MIME verification: the server must actually claim audio/video (octet-stream tolerated).
    if (ctype && !ctype.startsWith('video/') && !ctype.startsWith('audio/') && ctype !== 'application/octet-stream') {
      throw new PlatformError('NO_MEDIA', `That link serves "${ctype}", not an audio or video file.`);
    }
    const kind = ctype.startsWith('audio/') ? 'audio' : ctype.startsWith('video/') ? 'video' : expected.kind;
    let size = headerNumber(headers, 'content-length');
    const range = String(headers['content-range'] ?? '').match(/\/(\d+)$/);
    if (range) size = Number(range[1]);
    const fileName = decodeURIComponent(new URL(finalUrl).pathname.split('/').pop() ?? 'media');

    return {
      metadata: {
        platform: this.id,
        platformName: this.getPlatformName(),
        sourceUrl: v.normalizedUrl!,
        externalId: v.externalId!,
        title: fileName.replace(/\.[^.]+$/, '') || 'media',
        creator: new URL(finalUrl).hostname,
      },
      internal: { url: v.normalizedUrl!, ext, kind, mime: ctype && ctype !== 'application/octet-stream' ? ctype : expected.mime, size },
      notes: ['Duration and codecs are determined when the file is processed.'],
    };
  }

  async getAvailableFormats(resolved: ResolvedMetadata): Promise<ResolvedFormat[]> {
    const i = resolved.internal as { url: string; ext: string; kind: 'video' | 'audio'; mime: string; size?: number };
    if (i.kind === 'video') {
      return [
        nativeVideo({
          id: 'file',
          url: i.url,
          ext: i.ext,
          mimeType: i.mime,
          sizeBytes: i.size,
          isOriginal: true,
          label: `Original file (${i.ext.toUpperCase()})`,
          notes: ['Resolution is not reported by the host'],
        }),
      ];
    }
    return [
      nativeAudio({
        id: 'file',
        url: i.url,
        ext: i.ext,
        mimeType: i.mime,
        label: `Original file (${i.ext.toUpperCase()})`,
        sizeBytes: i.size,
        isOriginal: true,
        lossless: i.ext === 'flac' || i.ext === 'wav',
      }),
    ];
  }
}
