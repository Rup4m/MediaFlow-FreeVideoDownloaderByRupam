import type { DownloadCapability, MediaMetadata, PlatformId } from '@mediaflow/shared';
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
import { mapUpstreamError, positiveNumber, stripHtml, truncate } from './base';

export interface OEmbedResponse {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
  html?: string;
  duration?: number;
}

/**
 * Base for platforms where the only permitted third-party access is public
 * metadata (oEmbed or a public read API). These adapters never return
 * download formats: their getAvailableFormats() always returns [].
 */
export abstract class MetadataOnlyAdapter implements PlatformAdapter {
  abstract readonly id: PlatformId;
  abstract readonly pageHosts: readonly string[];
  abstract readonly fetchHosts: readonly string[];
  abstract getPlatformName(): string;
  abstract validateUrl(url: URL): UrlValidation;
  abstract getDownloadCapability(auth: AuthorizationContext): DownloadCapability;
  abstract getPlatformLimitations(): string[];
  /** Fetch metadata for a validated URL. */
  protected abstract fetchMetadata(v: UrlValidation, ctx: AdapterContext): Promise<Omit<MediaMetadata, 'platform' | 'platformName' | 'sourceUrl' | 'externalId'>>;

  canHandle(url: URL): boolean {
    return hostIn(url, this.pageHosts);
  }

  async getMediaMetadata(url: URL, ctx: AdapterContext): Promise<ResolvedMetadata> {
    const v = this.validateUrl(url);
    if (!v.valid) throw new PlatformError('INVALID_URL', v.reason!);
    const capability = this.getDownloadCapability(ctx.auth);
    if (!capability.metadata) throw new PlatformError('NOT_CONFIGURED', capability.summary, 422);
    let partial;
    try {
      partial = await this.fetchMetadata(v, ctx);
    } catch (err) {
      mapUpstreamError(err, this.getPlatformName());
    }
    return {
      metadata: {
        platform: this.id,
        platformName: this.getPlatformName(),
        sourceUrl: v.normalizedUrl!,
        externalId: v.externalId!,
        ...partial,
      },
    };
  }

  async getAvailableFormats(): Promise<ResolvedFormat[]> {
    return [];
  }

  protected async oembed(endpoint: string, ctx: AdapterContext, headers?: Record<string, string>): Promise<OEmbedResponse> {
    return ctx.http.getJson<OEmbedResponse>(endpoint, { allowedHosts: this.fetchHosts, signal: ctx.signal, headers });
  }

  protected fromOEmbed(o: OEmbedResponse, fallbackTitle: string) {
    const htmlText = o.html ? stripHtml(o.html.replace(/<\/p>[\s\S]*$/i, '')) : '';
    return {
      title: truncate(o.title?.trim() || htmlText || fallbackTitle, 200),
      creator: o.author_name,
      thumbnailUrl: o.thumbnail_url,
      durationSeconds: positiveNumber(o.duration),
    };
  }
}
