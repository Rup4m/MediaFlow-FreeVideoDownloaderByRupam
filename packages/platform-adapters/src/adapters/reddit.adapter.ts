import type { AdapterContext, UrlValidation } from '../adapter';
import { metadataOnly } from './base';
import { MetadataOnlyAdapter } from './oembed-base';

/** Reddit — public oEmbed metadata only. */
export class RedditAdapter extends MetadataOnlyAdapter {
  readonly id = 'reddit' as const;
  readonly pageHosts = ['reddit.com', 'www.reddit.com', 'old.reddit.com', 'new.reddit.com', 'm.reddit.com'];
  readonly fetchHosts = ['www.reddit.com'];

  getPlatformName() {
    return 'Reddit';
  }

  validateUrl(url: URL): UrlValidation {
    const m = url.pathname.match(/^\/r\/([A-Za-z0-9_]{2,25})\/comments\/([a-z0-9]{3,12})(?:\/([^/]*))?/i);
    if (!m) return { valid: false, reason: 'Use a reddit.com/r/<sub>/comments/<id> link.' };
    return {
      valid: true,
      externalId: m[2],
      normalizedUrl: `https://www.reddit.com/r/${m[1]}/comments/${m[2]}/${m[3] ?? ''}`,
    };
  }

  getDownloadCapability() {
    return metadataOnly("Reddit's Data API terms don't grant third-party apps rights to download user-submitted media.");
  }

  getPlatformLimitations() {
    return ['Metadata preview only via Reddit oEmbed; some posts (NSFW, quarantined, removed) return nothing.', 'Media downloads are not permitted.'];
  }

  protected async fetchMetadata(v: UrlValidation, ctx: AdapterContext) {
    const o = await this.oembed(`https://www.reddit.com/oembed?url=${encodeURIComponent(v.normalizedUrl!)}`, ctx);
    return this.fromOEmbed(o, 'Reddit post');
  }
}
