import { PlatformError, type UrlValidation } from '../adapter';
import { unsupported } from './base';
import { MetadataOnlyAdapter } from './oembed-base';

/**
 * Pinterest — recognised but not integrated. Pinterest's API requires the
 * pin owner's OAuth consent and its terms don't permit third-party media
 * downloading, so we only explain the limitation.
 */
export class PinterestAdapter extends MetadataOnlyAdapter {
  readonly id = 'pinterest' as const;
  readonly pageHosts = ['pinterest.com', 'www.pinterest.com', '*.pinterest.com', 'pin.it'];
  readonly fetchHosts: string[] = [];

  getPlatformName() {
    return 'Pinterest';
  }

  validateUrl(url: URL): UrlValidation {
    const m = url.pathname.match(/^\/pin\/(?:[\w-]*--)?(\d{5,25})/);
    if (url.hostname === 'pin.it') {
      const code = url.pathname.split('/')[1];
      return code ? { valid: true, externalId: code, normalizedUrl: `https://pin.it/${code}` } : { valid: false, reason: 'That pin.it link is not valid.' };
    }
    if (!m) return { valid: false, reason: 'Use a pinterest.com/pin/<id> link.' };
    return { valid: true, externalId: m[1], normalizedUrl: `https://www.pinterest.com/pin/${m[1]}/` };
  }

  getDownloadCapability() {
    return unsupported("Pinterest offers no public API for third-party media access, and its terms don't permit downloading pins' media.");
  }

  getPlatformLimitations() {
    return ['Not integrated: Pinterest requires owner OAuth for API access and does not permit third-party downloads.'];
  }

  protected async fetchMetadata(): Promise<never> {
    throw new PlatformError('NOT_PERMITTED', this.getDownloadCapability().summary);
  }
}
