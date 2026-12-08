import { PlatformError, type AdapterContext, type UrlValidation } from '../adapter';
import { metadataOnly, positiveNumber } from './base';
import { MetadataOnlyAdapter } from './oembed-base';

interface DmVideo {
  title?: string;
  'owner.screenname'?: string;
  duration?: number;
  thumbnail_720_url?: string;
  private?: boolean;
}

/** Dailymotion — public Data API (api.dailymotion.com) for metadata only. */
export class DailymotionAdapter extends MetadataOnlyAdapter {
  readonly id = 'dailymotion' as const;
  readonly pageHosts = ['dailymotion.com', 'www.dailymotion.com', 'dai.ly'];
  readonly fetchHosts = ['api.dailymotion.com'];

  getPlatformName() {
    return 'Dailymotion';
  }

  validateUrl(url: URL): UrlValidation {
    const id = url.hostname === 'dai.ly' ? url.pathname.split('/')[1] : url.pathname.match(/^\/video\/([a-z0-9]+)/i)?.[1];
    if (!id || !/^[a-z0-9]{5,12}$/i.test(id)) return { valid: false, reason: 'Use a dailymotion.com/video/<id> link.' };
    return { valid: true, externalId: id, normalizedUrl: `https://www.dailymotion.com/video/${id}` };
  }

  getDownloadCapability() {
    return metadataOnly("Dailymotion's API doesn't provide download files to third-party apps; only the uploader can download their own videos.");
  }

  getPlatformLimitations() {
    return ['Metadata preview only via the public Dailymotion Data API.', 'Private or geo-blocked videos may not return metadata.'];
  }

  protected async fetchMetadata(v: UrlValidation, ctx: AdapterContext) {
    const d = await ctx.http.getJson<DmVideo>(
      `https://api.dailymotion.com/video/${v.externalId}?fields=title,owner.screenname,duration,thumbnail_720_url,private`,
      { allowedHosts: this.fetchHosts, signal: ctx.signal },
    );
    if (d.private) throw new PlatformError('PRIVATE_OR_RESTRICTED', 'This Dailymotion video is private.', 403);
    return {
      title: d.title || 'Dailymotion video',
      creator: d['owner.screenname'],
      thumbnailUrl: d.thumbnail_720_url,
      durationSeconds: positiveNumber(d.duration),
    };
  }
}
