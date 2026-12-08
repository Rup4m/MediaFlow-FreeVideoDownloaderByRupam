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
import { nativeAudio, nativeVideo, safeId } from '../formats';
import { mapUpstreamError, positiveNumber } from './base';

/**
 * Internet Archive (archive.org) — public Metadata API.
 * https://archive.org/developers/md-read.html
 *
 * Items are published by uploaders who choose a license; many are public
 * domain. Lending-library ("access-restricted") items, dark items and files
 * marked private are never offered.
 */

interface IaFile {
  name: string;
  source?: 'original' | 'derivative' | 'metadata';
  original?: string;
  format?: string;
  size?: string;
  length?: string;
  height?: string;
  width?: string;
  title?: string;
  private?: string;
}

interface IaMetadataResponse {
  is_dark?: boolean;
  metadata?: Record<string, unknown>;
  files?: IaFile[];
}

interface IaFormatInfo {
  kind: 'video' | 'audio';
  mime: string;
  video?: string;
  audio?: string;
  lossless?: boolean;
  kbps?: number;
}

/** IA "format" names → what we can say with certainty about the file. */
const IA_FORMATS: Record<string, IaFormatInfo> = {
  'h.264': { kind: 'video', mime: 'video/mp4', video: 'H.264', audio: 'AAC' },
  'h.264 ia': { kind: 'video', mime: 'video/mp4', video: 'H.264', audio: 'AAC' },
  'h.264 hd': { kind: 'video', mime: 'video/mp4', video: 'H.264', audio: 'AAC' },
  mpeg4: { kind: 'video', mime: 'video/mp4' },
  '512kb mpeg4': { kind: 'video', mime: 'video/mp4' },
  'ogg video': { kind: 'video', mime: 'video/ogg', video: 'Theora', audio: 'Vorbis' },
  webm: { kind: 'video', mime: 'video/webm' },
  matroska: { kind: 'video', mime: 'video/x-matroska' },
  quicktime: { kind: 'video', mime: 'video/quicktime' },
  mpeg2: { kind: 'video', mime: 'video/mpeg' },
  mpeg1: { kind: 'video', mime: 'video/mpeg' },
  'cinepack': { kind: 'video', mime: 'video/x-msvideo' },
  'divx': { kind: 'video', mime: 'video/x-msvideo' },
  'windows media': { kind: 'video', mime: 'video/x-ms-wmv' },
  'vbr mp3': { kind: 'audio', mime: 'audio/mpeg', audio: 'MP3' },
  'ogg vorbis': { kind: 'audio', mime: 'audio/ogg', audio: 'Vorbis' },
  flac: { kind: 'audio', mime: 'audio/flac', audio: 'FLAC', lossless: true },
  '24bit flac': { kind: 'audio', mime: 'audio/flac', audio: 'FLAC', lossless: true },
  wave: { kind: 'audio', mime: 'audio/wav', audio: 'PCM', lossless: true },
  aiff: { kind: 'audio', mime: 'audio/aiff', audio: 'PCM', lossless: true },
  'apple lossless audio': { kind: 'audio', mime: 'audio/mp4', lossless: true },
};

function iaFormat(format: string | undefined): IaFormatInfo | undefined {
  if (!format) return undefined;
  const f = format.toLowerCase().trim();
  const cbr = f.match(/^(\d+)\s*kbps mp3$/);
  if (cbr) return { kind: 'audio', mime: 'audio/mpeg', audio: 'MP3', kbps: Number(cbr[1]) };
  return IA_FORMATS[f];
}

/** IA lengths are seconds ("370.2") or clock strings ("05:12", "1:02:03"). */
export function parseIaLength(v: string | undefined): number | undefined {
  if (!v) return undefined;
  if (v.includes(':')) {
    const parts = v.split(':').map(Number);
    if (parts.some((p) => !Number.isFinite(p))) return undefined;
    return parts.reduce((acc, p) => acc * 60 + p, 0) || undefined;
  }
  return positiveNumber(v);
}

const ID_RE = /^[A-Za-z0-9._-]{1,100}$/;

export class InternetArchiveAdapter implements PlatformAdapter {
  readonly id = 'internet-archive' as const;
  readonly pageHosts = ['archive.org', 'www.archive.org'];
  readonly fetchHosts = ['archive.org', '*.archive.org'];

  getPlatformName() {
    return 'Internet Archive';
  }

  canHandle(url: URL) {
    return hostIn(url, this.pageHosts);
  }

  validateUrl(url: URL): UrlValidation {
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (!['details', 'download', 'embed'].includes(parts[0] ?? '') || !parts[1]) {
      return { valid: false, reason: 'Use an archive.org/details/<item> link.' };
    }
    const id = parts[1];
    if (!ID_RE.test(id)) return { valid: false, reason: 'That Internet Archive identifier is not valid.' };
    const file = parts.slice(2).join('/');
    const normalizedUrl = `https://archive.org/details/${id}${file ? `/${file.split('/').map(encodeURIComponent).join('/')}` : ''}`;
    return { valid: true, externalId: file ? `${id}/${file}` : id, normalizedUrl };
  }

  getDownloadCapability(): DownloadCapability {
    return {
      status: 'supported',
      metadata: true,
      video: true,
      audio: true,
      summary: 'Public Internet Archive items via the official Metadata API. Lending-library and restricted items are excluded.',
    };
  }

  getPlatformLimitations() {
    return [
      'Only publicly downloadable files are offered; lending-library, dark and private files are excluded.',
      'Each item has its own license — check it on the item page before reusing content.',
      'Multi-file items show one media file; link directly to a file to pick another.',
    ];
  }

  async getMediaMetadata(url: URL, ctx: AdapterContext): Promise<ResolvedMetadata> {
    const v = this.validateUrl(url);
    if (!v.valid) throw new PlatformError('INVALID_URL', v.reason!);
    const [id, ...fileParts] = v.externalId!.split('/');
    const requestedFile = fileParts.join('/') || undefined;

    let data: IaMetadataResponse;
    try {
      data = await ctx.http.getJson<IaMetadataResponse>(`https://archive.org/metadata/${encodeURIComponent(id)}`, {
        allowedHosts: this.fetchHosts,
        signal: ctx.signal,
        maxBytes: 20 * 1024 * 1024,
        timeoutMs: 12_000, // archive.org connections occasionally stall; retry instead of waiting
        retries: 2,
      });
    } catch (err) {
      mapUpstreamError(err, this.getPlatformName());
    }
    if (!data || !data.metadata) throw new PlatformError('NOT_FOUND', 'That Internet Archive item does not exist.', 404);
    const md = data.metadata;
    if (data.is_dark || String(md['access-restricted-item']) === 'true') {
      throw new PlatformError(
        'PRIVATE_OR_RESTRICTED',
        'This Internet Archive item is restricted (lending library or unavailable) and cannot be downloaded.',
        403,
      );
    }

    // Group files by their root original so derivatives sit with their source.
    const files = (data.files ?? []).filter((f) => f.private !== 'true' && iaFormat(f.format));
    const byName = new Map((data.files ?? []).map((f) => [f.name, f]));
    const rootOf = (f: IaFile): string => {
      let cur = f;
      for (let i = 0; i < 5 && cur.source === 'derivative' && cur.original && byName.has(cur.original); i++) {
        cur = byName.get(cur.original)!;
      }
      return cur.name;
    };
    const groups = new Map<string, IaFile[]>();
    for (const f of files) groups.set(rootOf(f), [...(groups.get(rootOf(f)) ?? []), f]);
    if (!groups.size) throw new PlatformError('NO_MEDIA', 'This Internet Archive item has no downloadable audio or video files.');

    let chosenRoot: string | undefined;
    if (requestedFile) {
      const f = byName.get(requestedFile);
      if (!f) throw new PlatformError('NOT_FOUND', 'That file does not exist in this Internet Archive item.', 404);
      chosenRoot = rootOf(f);
      if (!groups.has(chosenRoot)) throw new PlatformError('NO_MEDIA', 'That file is not a downloadable audio or video file.');
    } else {
      const roots = [...groups.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      const hasKind = (r: string, k: 'video' | 'audio') => groups.get(r)!.some((f) => iaFormat(f.format)!.kind === k);
      chosenRoot = roots.find((r) => hasKind(r, 'video')) ?? roots[0];
    }
    const group = groups.get(chosenRoot)!;
    const notes: string[] = [];
    if (!requestedFile && groups.size > 1) {
      notes.push(`This item contains ${groups.size} media files; showing "${chosenRoot}". Link to a specific file to choose another.`);
    }

    const rootFile = byName.get(chosenRoot);
    const durationSeconds = group.map((f) => parseIaLength(f.length)).find((d) => d !== undefined);
    const str = (x: unknown) => (Array.isArray(x) ? x.join(', ') : typeof x === 'string' ? x : undefined);
    const title = (groups.size > 1 && rootFile?.title) || str(md.title) || id;

    return {
      metadata: {
        platform: this.id,
        platformName: this.getPlatformName(),
        sourceUrl: v.normalizedUrl!,
        externalId: v.externalId!,
        title,
        creator: str(md.creator),
        thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
        durationSeconds,
        license: str(md.licenseurl) ?? str(md.rights),
        description: undefined,
      },
      internal: { id, group },
      notes,
    };
  }

  async getAvailableFormats(resolved: ResolvedMetadata): Promise<ResolvedFormat[]> {
    const { id, group } = resolved.internal as { id: string; group: IaFile[] };
    const duration = resolved.metadata.durationSeconds;
    const formats: ResolvedFormat[] = [];
    for (const f of group) {
      const info = iaFormat(f.format)!;
      const url = `https://archive.org/download/${encodeURIComponent(id)}/${f.name.split('/').map(encodeURIComponent).join('/')}`;
      const ext = (f.name.split('.').pop() ?? '').toLowerCase();
      const size = positiveNumber(f.size);
      const isOriginal = f.source === 'original';
      const fid = safeId(`${isOriginal ? 'orig' : 'd'}-${f.format}-${f.name}`);
      const fileDuration = parseIaLength(f.length) ?? duration;
      if (info.kind === 'video') {
        const width = positiveNumber(f.width);
        const height = positiveNumber(f.height);
        formats.push(
          nativeVideo({
            id: fid,
            url,
            ext,
            mimeType: info.mime,
            width,
            height,
            videoCodec: info.video,
            audioCodec: info.audio,
            sizeBytes: size,
            isOriginal,
            label: height ? undefined : `${f.format} (resolution not reported)`,
            notes: [isOriginal ? 'Original upload' : `Archive derivative (${f.format})`],
          }),
        );
      } else {
        const kbps = info.kbps ?? (!info.lossless && size && fileDuration ? Math.round((size * 8) / fileDuration / 1000) : undefined);
        formats.push(
          nativeAudio({
            id: fid,
            url,
            ext,
            mimeType: info.mime,
            label: isOriginal ? `Original audio (${f.format})` : f.format!,
            audioCodec: info.audio,
            sourceAudioKbps: kbps,
            lossless: info.lossless,
            sizeBytes: size,
            isOriginal,
            notes: info.kbps ? [] : kbps ? [`~${kbps} kbps (average)`] : [],
          }),
        );
      }
    }
    return formats;
  }
}
