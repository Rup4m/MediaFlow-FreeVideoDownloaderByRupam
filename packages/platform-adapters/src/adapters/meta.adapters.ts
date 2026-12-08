import type { AdapterContext, AuthorizationContext, UrlValidation } from '../adapter';
import { metadataOnly, unsupported } from './base';
import { MetadataOnlyAdapter } from './oembed-base';

const META_GRAPH = 'https://graph.facebook.com/v21.0';

/**
 * Shared Meta oEmbed logic. Meta's oEmbed Read endpoints require an app
 * access token ("{app-id}|{client-token}") from a Meta app with the oEmbed
 * Read feature. Meta's terms forbid downloading Instagram/Facebook media
 * through third-party apps, so these adapters are metadata-only.
 */
abstract class MetaOEmbedAdapter extends MetadataOnlyAdapter {
  readonly fetchHosts = ['graph.facebook.com'];
  protected abstract readonly endpoint: string;
  protected abstract readonly downloadReason: string;

  getDownloadCapability(auth: AuthorizationContext) {
    if (!auth.metaOEmbedToken) {
      return unsupported(`${this.downloadReason} Metadata preview needs a Meta oEmbed token configured by the server operator.`);
    }
    return metadataOnly(this.downloadReason);
  }

  protected async fetchMetadata(v: UrlValidation, ctx: AdapterContext) {
    const o = await this.oembed(
      `${META_GRAPH}/${this.endpoint}?omitscript=true&url=${encodeURIComponent(v.normalizedUrl!)}&access_token=${encodeURIComponent(ctx.auth.metaOEmbedToken!)}`,
      ctx,
    );
    return this.fromOEmbed(o, `${this.getPlatformName()} post`);
  }
}

export class InstagramAdapter extends MetaOEmbedAdapter {
  readonly id = 'instagram' as const;
  readonly pageHosts = ['instagram.com', 'www.instagram.com'];
  protected readonly endpoint = 'instagram_oembed';
  protected readonly downloadReason = "Instagram's terms don't permit downloading media through third-party apps.";

  getPlatformName() {
    return 'Instagram';
  }

  validateUrl(url: URL): UrlValidation {
    const m = url.pathname.match(/^\/(?:[A-Za-z0-9_.]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})/);
    if (!m) return { valid: false, reason: 'Use an instagram.com/p/… or /reel/… link.' };
    const kind = m[1] === 'reels' ? 'reel' : m[1];
    return { valid: true, externalId: m[2], normalizedUrl: `https://www.instagram.com/${kind}/${m[2]}/` };
  }

  getPlatformLimitations() {
    return ['Public posts only, metadata preview only (requires operator Meta oEmbed token).', 'Private accounts are never accessed.', 'Downloads are not permitted.'];
  }
}

export class FacebookAdapter extends MetaOEmbedAdapter {
  readonly id = 'facebook' as const;
  readonly pageHosts = ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.watch', 'web.facebook.com'];
  protected readonly endpoint = 'oembed_video';
  protected readonly downloadReason = "Facebook's terms don't permit downloading videos through third-party apps.";

  getPlatformName() {
    return 'Facebook';
  }

  validateUrl(url: URL): UrlValidation {
    if (url.hostname === 'fb.watch') {
      const id = url.pathname.split('/')[1];
      if (!id || !/^[A-Za-z0-9_-]{4,20}$/.test(id)) return { valid: false, reason: 'That fb.watch link is not valid.' };
      return { valid: true, externalId: id, normalizedUrl: `https://fb.watch/${id}/` };
    }
    const v = url.searchParams.get('v');
    if (url.pathname.startsWith('/watch') && v && /^\d{5,25}$/.test(v)) {
      return { valid: true, externalId: v, normalizedUrl: `https://www.facebook.com/watch/?v=${v}` };
    }
    const m = url.pathname.match(/^\/(?:[A-Za-z0-9.]+\/videos\/|reel\/|videos\/)(\d{5,25})/);
    if (!m) return { valid: false, reason: 'Use a public Facebook video link (facebook.com/…/videos/<id>).' };
    return { valid: true, externalId: m[1], normalizedUrl: `https://www.facebook.com/watch/?v=${m[1]}` };
  }

  getPlatformLimitations() {
    return ['Public videos only, metadata preview only (requires operator Meta oEmbed token).', 'Downloads are not permitted.'];
  }
}
