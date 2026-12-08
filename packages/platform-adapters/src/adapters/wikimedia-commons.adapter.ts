import type { DownloadCapability } from '@mediaflow/shared';
import {
  PlatformError,
  hostIn,
  type AdapterContext,
  type PlatformAdapter,
  type ResolvedFormat,
  type ResolvedMetadata,
  type UrlValidation,
} from '../adapter';
import { nativeAudio, nativeVideo, normalizeCodec, parseMimeCodecs, safeId } from '../formats';
import { headerNumber } from '../net/safe-http';
import { mapUpstreamError, positiveNumber, stripHtml } from './base';

/**
 * Wikimedia Commons — MediaWiki Action API (prop=videoinfo).
 * Every file on Commons is freely licensed; derivatives are the official
 * transcodes produced by the TimedMediaHandler extension.
 */

type MetaEntry = { name: string | number; value: unknown };

interface VideoInfo {
  size?: number;
  width?: number;
  height?: number;
  duration?: number;
  url?: string;
  mime?: string;
  mediatype?: string;
  thumburl?: string;
  metadata?: MetaEntry[] | null;
  extmetadata?: Record<string, { value?: unknown }>;
  derivatives?: Array<{
    src: string;
    type: string;
    transcodekey?: string;
    width?: number;
    height?: number;
    bandwidth?: number;
  }>;
}

interface QueryResponse {
  query?: { pages?: Array<{ title?: string; missing?: boolean; invalid?: boolean; videoinfo?: VideoInfo[] }> };
  error?: { info?: string };
}

function metaGet(list: unknown, name: string): unknown {
  if (!Array.isArray(list)) return undefined;
  return (list as MetaEntry[]).find((e) => e && e.name === name)?.value;
}

const EXT_MIME: Record<string, string> = {
  webm: 'video/webm',
  ogv: 'video/ogg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  mpg: 'video/mpeg',
  mpeg: 'video/mpeg',
  flac: 'audio/flac',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
};

export class WikimediaCommonsAdapter implements PlatformAdapter {
  readonly id = 'wikimedia-commons' as const;
  readonly pageHosts = ['commons.wikimedia.org', 'commons.m.wikimedia.org', 'upload.wikimedia.org'];
  readonly fetchHosts = ['commons.wikimedia.org', 'upload.wikimedia.org'];

  getPlatformName() {
    return 'Wikimedia Commons';
  }

  canHandle(url: URL) {
    return hostIn(url, this.pageHosts);
  }

  validateUrl(url: URL): UrlValidation {
    let fileName: string | undefined;
    if (url.hostname === 'upload.wikimedia.org') {
      // /wikipedia/commons/a/ab/Name.webm  or  /wikipedia/commons/transcoded/a/ab/Name.webm/Name.webm.720p.vp9.webm
      const parts = url.pathname.split('/').filter(Boolean);
      if (parts[0] !== 'wikipedia' || parts[1] !== 'commons') return { valid: false, reason: 'Only Wikimedia Commons files are supported.' };
      fileName = parts[2] === 'transcoded' ? parts[5] : parts[4];
    } else {
      const m = url.pathname.match(/^\/wiki\/(File:.+)$/i);
      const titleParam = url.searchParams.get('title');
      const raw = m?.[1] ?? (titleParam?.startsWith('File:') ? titleParam : undefined);
      fileName = raw ? raw.slice(5) : undefined;
    }
    if (!fileName) return { valid: false, reason: 'Use a commons.wikimedia.org/wiki/File:… link to a video or audio file.' };
    let decoded: string;
    try {
      decoded = decodeURIComponent(fileName).replace(/_/g, ' ').trim();
    } catch {
      return { valid: false, reason: 'That file name could not be read.' };
    }
    if (!decoded || decoded.length > 240 || /[#<>[\]|{}]/.test(decoded)) return { valid: false, reason: 'That file name is not valid.' };
    return {
      valid: true,
      externalId: `File:${decoded}`,
      normalizedUrl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(`File:${decoded.replace(/ /g, '_')}`).replace(/%3A/g, ':')}`,
    };
  }

  getDownloadCapability(): DownloadCapability {
    return {
      status: 'supported',
      metadata: true,
      video: true,
      audio: true,
      summary: 'Freely licensed video and audio from Wikimedia Commons, including its official transcodes.',
    };
  }

  getPlatformLimitations() {
    return [
      'Commons files are freely licensed, but most licenses require attribution — the license is shown with each file.',
      'Only resolutions Commons has actually transcoded are offered.',
    ];
  }

  async getMediaMetadata(url: URL, ctx: AdapterContext): Promise<ResolvedMetadata> {
    const v = this.validateUrl(url);
    if (!v.valid) throw new PlatformError('INVALID_URL', v.reason!);
    const api = new URL('https://commons.wikimedia.org/w/api.php');
    api.search = new URLSearchParams({
      action: 'query',
      format: 'json',
      formatversion: '2',
      titles: v.externalId!,
      prop: 'videoinfo',
      viprop: 'url|size|mime|mediatype|derivatives|metadata|extmetadata',
      viurlwidth: '640',
      maxlag: '5',
    }).toString();

    let data: QueryResponse;
    try {
      data = await ctx.http.getJson<QueryResponse>(api.toString(), { allowedHosts: this.fetchHosts, signal: ctx.signal });
    } catch (err) {
      mapUpstreamError(err, this.getPlatformName());
    }
    const page = data.query?.pages?.[0];
    if (!page || page.missing || page.invalid) throw new PlatformError('NOT_FOUND', 'That file does not exist on Wikimedia Commons.', 404);
    const info = page.videoinfo?.[0];
    if (!info || !info.url) throw new PlatformError('NOT_FOUND', 'That file does not exist on Wikimedia Commons.', 404);
    if (info.mediatype !== 'VIDEO' && info.mediatype !== 'AUDIO') {
      throw new PlatformError('NO_MEDIA', 'That Commons file is not a video or audio file.');
    }
    const ext = (s: string | undefined) => (typeof s === 'string' ? stripHtml(s) : undefined);
    const em = info.extmetadata ?? {};
    const pageTitle = (page.title ?? v.externalId!).replace(/^File:/, '');
    const title = ext(em.ObjectName?.value as string) || pageTitle.replace(/\.[a-z0-9]+$/i, '');
    const duration =
      positiveNumber(info.duration) ?? positiveNumber(metaGet(info.metadata, 'playtime_seconds')) ?? positiveNumber(metaGet(info.metadata, 'length'));

    return {
      metadata: {
        platform: this.id,
        platformName: this.getPlatformName(),
        sourceUrl: v.normalizedUrl!,
        externalId: v.externalId!,
        title,
        creator: ext(em.Artist?.value as string)?.slice(0, 200) || undefined,
        thumbnailUrl: info.thumburl,
        durationSeconds: duration,
        license: ext(em.LicenseShortName?.value as string),
        description: ext(em.ImageDescription?.value as string)?.slice(0, 500),
      },
      internal: { info, pageTitle },
    };
  }

  async getAvailableFormats(resolved: ResolvedMetadata, ctx: AdapterContext): Promise<ResolvedFormat[]> {
    const { info, pageTitle } = resolved.internal as { info: VideoInfo; pageTitle: string };
    const duration = resolved.metadata.durationSeconds;
    const formats: ResolvedFormat[] = [];

    // ── Original upload ──
    const origUrl = stripTracking(info.url!);
    const origExt = (pageTitle.split('.').pop() ?? '').toLowerCase();
    const md = info.metadata;
    const videoMeta = metaGet(md, 'video');
    const audioMeta = metaGet(md, 'audio');
    const vCodec = normalizeCodec(String(metaGet(videoMeta, 'dataformat') ?? ''));
    const aCodec = normalizeCodec(String(metaGet(audioMeta, 'dataformat') ?? ''));
    const aKbps = positiveNumber(metaGet(audioMeta, 'bitrate'));
    const hasAudio = audioMeta !== undefined ? true : videoMeta !== undefined ? false : undefined;
    const lossless = metaGet(audioMeta, 'lossless') === true || ['flac', 'wav'].includes(origExt);

    if (info.mediatype === 'VIDEO') {
      formats.push(
        nativeVideo({
          id: 'original',
          url: origUrl,
          ext: origExt,
          mimeType: info.mime ?? EXT_MIME[origExt] ?? 'application/octet-stream',
          width: positiveNumber(info.width),
          height: positiveNumber(info.height),
          videoCodec: vCodec,
          audioCodec: aCodec,
          hasAudio,
          sizeBytes: positiveNumber(info.size),
          isOriginal: true,
          sourceAudioKbps: aKbps ? Math.round(aKbps / 1000) : undefined,
          notes: ['Original upload'],
        }),
      );
    } else {
      formats.push(
        nativeAudio({
          id: 'original',
          url: origUrl,
          ext: origExt,
          mimeType: info.mime ?? EXT_MIME[origExt] ?? 'application/octet-stream',
          label: `Original audio (${origExt.toUpperCase()})`,
          audioCodec: aCodec ?? (origExt === 'mp3' ? 'MP3' : origExt === 'flac' ? 'FLAC' : undefined),
          sourceAudioKbps: aKbps ? Math.round(aKbps / 1000) : undefined,
          lossless,
          sizeBytes: positiveNumber(info.size),
          isOriginal: true,
        }),
      );
    }

    // ── Official transcodes ── (skip adaptive manifests; we only deliver files)
    const derivs = (info.derivatives ?? []).filter(
      (d) => d.src && !/dash|mpegurl|m3u8|mpd/i.test(d.type) && !/\.(mpd|m3u8)$/i.test(d.src) && d.src !== info.url,
    );
    // Verify each transcode exists and get its real size with HEAD requests.
    // Two at a time: upload.wikimedia.org rate-limits bursts (HTTP 429).
    //   2xx → real size · 404/410 → transcode doesn't exist (drop) · other → keep, size estimated
    const sizes = await mapLimit(derivs, 2, async (d) => {
      try {
        const r = await ctx.http.head(d.src, { allowedHosts: this.fetchHosts, signal: ctx.signal, timeoutMs: 8000 });
        if (r.status === 404 || r.status === 410) return null;
        return r.status >= 200 && r.status < 300 ? (headerNumber(r.headers, 'content-length') ?? -1) : -1;
      } catch {
        return -1; // network hiccup: keep the format, size unknown
      }
    });
    derivs.forEach((d, i) => {
      const size = sizes[i];
      if (size === null) return; // transcode listed but missing on the server
      const parsed = parseMimeCodecs(d.type);
      const ext = (d.transcodekey?.split('.').pop() ?? d.src.split('.').pop() ?? '').toLowerCase();
      const known = size > 0 ? size : undefined;
      const estimate = !known && d.bandwidth && d.bandwidth > 0 && duration ? Math.round((d.bandwidth * duration) / 8) : undefined;
      const id = safeId(`t-${d.transcodekey ?? ext}`);
      if (parsed.mime.startsWith('video/')) {
        formats.push(
          nativeVideo({
            id,
            url: d.src,
            ext,
            mimeType: parsed.mime,
            width: positiveNumber(d.width),
            height: positiveNumber(d.height),
            videoCodec: parsed.video,
            audioCodec: parsed.audio,
            hasAudio: parsed.codecs.length ? Boolean(parsed.audio) : hasAudio,
            sizeBytes: known ?? estimate,
            sizeIsEstimate: !known,
            bitrateKbps: d.bandwidth && d.bandwidth > 0 ? Math.round(d.bandwidth / 1000) : undefined,
            isOriginal: false,
            notes: ['Official Commons transcode'],
          }),
        );
      } else if (parsed.mime.startsWith('audio/')) {
        const codec = parsed.audio ?? (ext === 'mp3' ? 'MP3' : undefined);
        const kbps = d.bandwidth && d.bandwidth > 0 ? Math.round(d.bandwidth / 1000) : undefined;
        formats.push(
          nativeAudio({
            id,
            url: d.src,
            ext,
            mimeType: parsed.mime,
            label: `${codec ?? ext.toUpperCase()}${kbps ? ` ~${kbps} kbps` : ''}`,
            audioCodec: codec,
            sourceAudioKbps: kbps,
            sizeBytes: known ?? estimate,
            sizeIsEstimate: !known,
            isOriginal: false,
            notes: ['Official Commons transcode'],
          }),
        );
      }
    });
    return formats;
  }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

function stripTracking(u: string): string {
  const url = new URL(u);
  for (const k of [...url.searchParams.keys()]) if (k.startsWith('utm_')) url.searchParams.delete(k);
  return url.toString();
}
