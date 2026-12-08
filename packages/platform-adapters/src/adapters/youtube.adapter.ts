import type { UrlValidation } from '../adapter';
import type { AdapterContext } from '../adapter';
import { metadataOnly } from './base';
import { MetadataOnlyAdapter } from './oembed-base';

const ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * YouTube — public oEmbed for metadata only.
 * YouTube's Terms of Service prohibit downloading content unless YouTube shows
 * a download button/link for it, and the YouTube API offers no download
 * endpoint for third-party apps. So this adapter never returns formats.
 */
export class YouTubeAdapter extends MetadataOnlyAdapter {
  readonly id = 'youtube' as const;
  readonly pageHosts = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'];
  readonly fetchHosts = ['www.youtube.com'];

  getPlatformName() {
    return 'YouTube';
  }

  validateUrl(url: URL): UrlValidation {
    let id: string | null = null;
    if (url.hostname === 'youtu.be') id = url.pathname.split('/')[1] ?? null;
    else {
      id = url.searchParams.get('v');
      const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
      if (!id && m) id = m[1];
    }
    if (!id || !ID.test(id)) return { valid: false, reason: 'That does not look like a YouTube video link.' };
    return { valid: true, externalId: id, normalizedUrl: `https://www.youtube.com/watch?v=${id}` };
  }

  getDownloadCapability() {
    return metadataOnly(
      "YouTube's Terms of Service don't allow third-party downloading, and YouTube offers no download API. Use YouTube's own offline features (e.g. YouTube Premium) instead.",
    );
  }

  getPlatformLimitations() {
    return [
      'Metadata preview only (title, channel, thumbnail) via YouTube oEmbed.',
      'Downloads are not available: YouTube permits downloading only through its own features.',
      'Private, age-restricted or embed-disabled videos may not return metadata.',
    ];
  }

  protected async fetchMetadata(v: UrlValidation, ctx: AdapterContext) {
    const o = await this.oembed(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(v.normalizedUrl!)}`, ctx);
    return this.fromOEmbed(o, 'YouTube video');
  }
}
