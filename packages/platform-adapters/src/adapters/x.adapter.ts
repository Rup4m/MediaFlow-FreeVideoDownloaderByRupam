import type { AdapterContext, UrlValidation } from '../adapter';
import { metadataOnly } from './base';
import { MetadataOnlyAdapter } from './oembed-base';

/** X (Twitter) — public oEmbed (publish.x.com) for post text/author only. */
export class XAdapter extends MetadataOnlyAdapter {
  readonly id = 'x' as const;
  readonly pageHosts = ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com', 'mobile.x.com'];
  readonly fetchHosts = ['publish.x.com', 'publish.twitter.com'];

  getPlatformName() {
    return 'X (Twitter)';
  }

  validateUrl(url: URL): UrlValidation {
    const m = url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,25})/);
    if (!m) return { valid: false, reason: 'Use an x.com/<user>/status/<id> link.' };
    return { valid: true, externalId: m[2], normalizedUrl: `https://x.com/${m[1]}/status/${m[2]}` };
  }

  getDownloadCapability() {
    return metadataOnly("X's Developer Agreement doesn't grant third-party apps rights to download media from posts.");
  }

  getPlatformLimitations() {
    return ['Metadata preview only (post text and author) via X oEmbed. No thumbnail or duration is provided.', 'Media downloads are not permitted.'];
  }

  protected async fetchMetadata(v: UrlValidation, ctx: AdapterContext) {
    const o = await this.oembed(`https://publish.x.com/oembed?omit_script=true&url=${encodeURIComponent(v.normalizedUrl!)}`, ctx);
    const meta = this.fromOEmbed({ ...o, title: undefined }, 'Post on X');
    return { ...meta, creator: o.author_name ? `@${o.author_name}` : undefined };
  }
}
