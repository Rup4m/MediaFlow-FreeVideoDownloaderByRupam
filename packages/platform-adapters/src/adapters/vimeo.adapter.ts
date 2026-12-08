import type { DownloadCapability } from '@mediaflow/shared';
import {
  PlatformError,
  hostIn,
  type AdapterContext,
  type AuthorizationContext,
  type PlatformAdapter,
  type ResolvedFormat,
  type ResolvedMetadata,
  type UrlValidation,
} from '../adapter';
import { nativeVideo, safeId } from '../formats';
import { SafeHttpError } from '../net/safe-http';
import { mapUpstreamError, positiveNumber } from './base';

/**
 * Vimeo — official API (https://developer.vimeo.com/api/reference/videos).
 *
 * Metadata: public oEmbed endpoint (no credentials needed).
 * Downloads: only the `download` links the Vimeo API returns for the
 * operator's access token. Vimeo returns these only when the token's account
 * is permitted to download the video (typically the owner, or videos whose
 * owner enabled downloads). We never construct download URLs ourselves.
 */

interface VimeoDownload {
  quality?: string;
  rendition?: string;
  type?: string;
  width?: number;
  height?: number;
  link?: string;
  expires?: string;
  size?: number;
  fps?: number;
  public_name?: string;
}

interface VimeoVideo {
  name?: string;
  description?: string;
  duration?: number;
  user?: { name?: string };
  pictures?: { sizes?: Array<{ width: number; link: string }> };
  download?: VimeoDownload[];
  license?: string;
}

interface VimeoOEmbed {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
  duration?: number;
}

export class VimeoAdapter implements PlatformAdapter {
  readonly id = 'vimeo' as const;
  readonly pageHosts = ['vimeo.com', 'www.vimeo.com', 'player.vimeo.com'];
  readonly fetchHosts = [
    'vimeo.com',
    'api.vimeo.com',
    'player.vimeo.com',
    '*.vimeocdn.com',
    'vod-progressive.akamaized.net',
    'vod-progressive-ak.vimeocdn.com',
  ];

  getPlatformName() {
    return 'Vimeo';
  }

  canHandle(url: URL) {
    return hostIn(url, this.pageHosts);
  }

  validateUrl(url: URL): UrlValidation {
    const m = url.pathname.match(/(?:^|\/)(\d{5,12})(?:\/([0-9a-f]{6,20}))?\/?$/i);
    if (!m) return { valid: false, reason: 'Use a vimeo.com/<video-id> link.' };
    const id = m[1];
    const hash = m[2] ?? url.searchParams.get('h') ?? undefined;
    if (hash && !/^[0-9a-f]{6,20}$/i.test(hash)) return { valid: false, reason: 'That Vimeo link is malformed.' };
    return {
      valid: true,
      externalId: hash ? `${id}:${hash}` : id,
      normalizedUrl: `https://vimeo.com/${id}${hash ? `/${hash}` : ''}`,
    };
  }

  getDownloadCapability(auth: AuthorizationContext): DownloadCapability {
    if (!auth.vimeoAccessToken) {
      return {
        status: 'requires-configuration',
        metadata: true,
        video: false,
        audio: false,
        summary: 'Metadata works now. Downloads need a Vimeo API access token configured by the server operator.',
      };
    }
    return {
      status: 'supported',
      metadata: true,
      video: true,
      audio: true,
      summary: 'Downloads through the official Vimeo API for videos the configured account is permitted to download.',
    };
  }

  getPlatformLimitations() {
    return [
      'Vimeo only provides download files when the video owner allows it for the API account in use.',
      'Download links issued by Vimeo expire; re-analyze the link if a download expires.',
      'Private videos and paid (Vimeo OTT / On Demand) content are not supported.',
    ];
  }

  async getMediaMetadata(url: URL, ctx: AdapterContext): Promise<ResolvedMetadata> {
    const v = this.validateUrl(url);
    if (!v.valid) throw new PlatformError('INVALID_URL', v.reason!);
    const [id, hash] = v.externalId!.split(':');
    const token = ctx.auth.vimeoAccessToken;
    const notes: string[] = [];

    if (token) {
      try {
        const fields = 'name,description,duration,user.name,pictures.sizes,download,license';
        const video = await ctx.http.getJson<VimeoVideo>(
          `https://api.vimeo.com/videos/${id}${hash ? `:${hash}` : ''}?fields=${fields}`,
          {
            allowedHosts: this.fetchHosts,
            signal: ctx.signal,
            headers: { authorization: `bearer ${token}`, accept: 'application/vnd.vimeo.*+json;version=3.4' },
          },
        );
        const pics = video.pictures?.sizes ?? [];
        const thumb = pics.find((p) => p.width >= 640) ?? pics[pics.length - 1];
        if (!video.download?.length) {
          notes.push('The video owner has not made download files available to this server\'s Vimeo account.');
        }
        return {
          metadata: {
            platform: this.id,
            platformName: 'Vimeo',
            sourceUrl: v.normalizedUrl!,
            externalId: v.externalId!,
            title: video.name || `Vimeo video ${id}`,
            creator: video.user?.name,
            thumbnailUrl: thumb?.link,
            durationSeconds: positiveNumber(video.duration),
            license: video.license,
            description: video.description?.slice(0, 500),
          },
          internal: { downloads: video.download ?? [] },
          notes,
        };
      } catch (err) {
        // 403/404 via the API: fall through to public oEmbed for metadata only.
        if (!(err instanceof SafeHttpError && err.code === 'BAD_STATUS' && (err.status === 403 || err.status === 404))) {
          mapUpstreamError(err, 'Vimeo');
        }
        notes.push('This server\'s Vimeo account cannot access this video\'s files.');
      }
    } else {
      notes.push('Vimeo downloads are not configured on this server (VIMEO_ACCESS_TOKEN).');
    }

    let o: VimeoOEmbed;
    try {
      o = await ctx.http.getJson<VimeoOEmbed>(
        `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(v.normalizedUrl!)}`,
        { allowedHosts: this.fetchHosts, signal: ctx.signal },
      );
    } catch (err) {
      mapUpstreamError(err, 'Vimeo');
    }
    return {
      metadata: {
        platform: this.id,
        platformName: 'Vimeo',
        sourceUrl: v.normalizedUrl!,
        externalId: v.externalId!,
        title: o.title || `Vimeo video ${id}`,
        creator: o.author_name,
        thumbnailUrl: o.thumbnail_url,
        durationSeconds: positiveNumber(o.duration),
      },
      internal: { downloads: [] },
      notes,
    };
  }

  async getAvailableFormats(resolved: ResolvedMetadata): Promise<ResolvedFormat[]> {
    const { downloads } = resolved.internal as { downloads: VimeoDownload[] };
    return downloads
      .filter((d) => d.link && (d.type ?? '').startsWith('video/'))
      .map((d) => {
        const isOriginal = d.quality === 'source';
        const ext = d.type === 'video/mp4' ? 'mp4' : d.type === 'video/quicktime' ? 'mov' : d.type === 'video/webm' ? 'webm' : 'mp4';
        return nativeVideo({
          id: safeId(`v-${d.rendition ?? d.quality}-${d.width}x${d.height}`),
          url: d.link!,
          ext,
          mimeType: d.type!,
          width: positiveNumber(d.width),
          height: positiveNumber(d.height),
          fps: positiveNumber(d.fps),
          sizeBytes: positiveNumber(d.size),
          isOriginal,
          expiresAt: d.expires,
          notes: [isOriginal ? 'Original file uploaded by the creator' : `Vimeo rendition (${d.public_name ?? d.rendition ?? d.quality})`],
        });
      });
  }
}
