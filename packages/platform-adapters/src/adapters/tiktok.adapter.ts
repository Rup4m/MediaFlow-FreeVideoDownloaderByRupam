import type { AdapterContext, UrlValidation } from '../adapter';
import { metadataOnly } from './base';
import { MetadataOnlyAdapter } from './oembed-base';

/** TikTok — public oEmbed metadata only. TikTok's terms do not permit third-party downloads. */
export class TikTokAdapter extends MetadataOnlyAdapter {
  readonly id = 'tiktok' as const;
  readonly pageHosts = ['tiktok.com', 'www.tiktok.com', 'm.tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com'];
  readonly fetchHosts = ['www.tiktok.com'];

  getPlatformName() {
    return 'TikTok';
  }

  validateUrl(url: URL): UrlValidation {
    const m = url.pathname.match(/^\/@([\w.-]{1,40})\/(?:video|photo)\/(\d{8,25})/);
    if (m) return { valid: true, externalId: m[2], normalizedUrl: `https://www.tiktok.com/@${m[1]}/video/${m[2]}` };
    const short = url.pathname.match(/^\/([A-Za-z0-9]{5,20})\/?$/);
    if (['vm.tiktok.com', 'vt.tiktok.com'].includes(url.hostname) && short) {
      return { valid: true, externalId: short[1], normalizedUrl: `https://${url.hostname}/${short[1]}/` };
    }
    return { valid: false, reason: 'Use a tiktok.com/@user/video/<id> link.' };
  }

  getDownloadCapability() {
    return metadataOnly(
      "TikTok's terms don't permit third-party downloading. Creators can allow downloads inside the TikTok app, which is the supported way to save videos.",
    );
  }

  getPlatformLimitations() {
    return ['Metadata preview only via TikTok oEmbed.', 'Downloads are only available inside the TikTok app when the creator allows them.'];
  }

  protected async fetchMetadata(v: UrlValidation, ctx: AdapterContext) {
    const o = await this.oembed(`https://www.tiktok.com/oembed?url=${encodeURIComponent(v.normalizedUrl!)}`, ctx);
    return this.fromOEmbed(o, 'TikTok video');
  }
}
