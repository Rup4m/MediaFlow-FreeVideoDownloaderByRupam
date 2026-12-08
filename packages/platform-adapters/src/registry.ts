import type { PlatformInfo } from '@mediaflow/shared';
import { PlatformError, type AdapterContext, type AuthorizationContext, type PlatformAdapter, type ResolvedFormat, type ResolvedMetadata } from './adapter';
import { DailymotionAdapter } from './adapters/dailymotion.adapter';
import { DirectMediaAdapter } from './adapters/direct.adapter';
import { InternetArchiveAdapter } from './adapters/internet-archive.adapter';
import { FacebookAdapter, InstagramAdapter } from './adapters/meta.adapters';
import { PinterestAdapter } from './adapters/pinterest.adapter';
import { RedditAdapter } from './adapters/reddit.adapter';
import { TikTokAdapter } from './adapters/tiktok.adapter';
import { TwitchAdapter } from './adapters/twitch.adapter';
import { VimeoAdapter } from './adapters/vimeo.adapter';
import { WikimediaCommonsAdapter } from './adapters/wikimedia-commons.adapter';
import { XAdapter } from './adapters/x.adapter';
import { YouTubeAdapter } from './adapters/youtube.adapter';
import { deriveFormats } from './formats';

export const MAX_URL_LENGTH = 2048;

/** Parse and minimally normalise user input. Throws PlatformError on junk. */
export function parseUserUrl(input: string): URL {
  const raw = (input ?? '').trim();
  if (!raw) throw new PlatformError('INVALID_URL', 'Paste a link first.', 400);
  if (raw.length > MAX_URL_LENGTH) throw new PlatformError('INVALID_URL', 'That link is too long.', 400);
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f]/.test(raw)) throw new PlatformError('INVALID_URL', 'Links cannot contain spaces or control characters.', 400);
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new PlatformError('INVALID_URL', "That doesn't look like a valid link.", 400);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new PlatformError('INVALID_URL', 'Only http(s) links are supported.', 400);
  }
  if (url.username || url.password) throw new PlatformError('INVALID_URL', 'Links with embedded credentials are not accepted.', 400);
  url.hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  return url;
}

export interface DetectedPlatform {
  adapter: PlatformAdapter;
  url: URL;
  normalizedUrl: string;
}

export interface AnalysisResult {
  adapter: PlatformAdapter;
  resolved: ResolvedMetadata;
  formats: ResolvedFormat[];
  notes: string[];
}

export class AdapterRegistry {
  constructor(private readonly adapters: PlatformAdapter[]) {}

  all(): PlatformAdapter[] {
    return [...this.adapters];
  }

  get(id: string): PlatformAdapter | undefined {
    return this.adapters.find((a) => a.id === id);
  }

  /** Find the adapter for a URL; the generic direct-file adapter is always tried last. */
  detect(input: string): DetectedPlatform {
    const url = parseUserUrl(input);
    const ordered = [...this.adapters.filter((a) => a.id !== 'direct'), ...this.adapters.filter((a) => a.id === 'direct')];
    const adapter = ordered.find((a) => a.canHandle(url));
    if (!adapter) {
      throw new PlatformError(
        'UNSUPPORTED_URL',
        `${url.hostname} isn't a supported platform. See the list of supported platforms.`,
        422,
      );
    }
    const v = adapter.validateUrl(url);
    if (!v.valid) throw new PlatformError('INVALID_URL', v.reason ?? 'That link is not valid for this platform.', 400);
    return { adapter, url: new URL(v.normalizedUrl!), normalizedUrl: v.normalizedUrl! };
  }

  /**
   * Full analysis: metadata from the platform, then (only if the platform
   * permits downloads) native formats + legitimately derivable conversions.
   */
  async analyze(input: string, ctx: AdapterContext): Promise<AnalysisResult> {
    const { adapter, url } = this.detect(input);
    const resolved = await adapter.getMediaMetadata(url, ctx);
    const capability = adapter.getDownloadCapability(ctx.auth);
    const notes = [...(resolved.notes ?? [])];
    if (!capability.video && !capability.audio) return { adapter, resolved, formats: [], notes };
    const native = await adapter.getAvailableFormats(resolved, ctx);
    if (!native.length) return { adapter, resolved, formats: [], notes };
    const derived = deriveFormats(native, resolved.metadata, ctx.limits);
    return { adapter, resolved, formats: derived.formats, notes: [...notes, ...derived.notes] };
  }

  platformInfo(auth: AuthorizationContext): PlatformInfo[] {
    return this.adapters.map((a) => ({
      id: a.id,
      name: a.getPlatformName(),
      domains: a.pageHosts.filter((h) => h !== '*' && !h.startsWith('*.') && !h.startsWith('www.') && !h.startsWith('m.')),
      capability: a.getDownloadCapability(auth),
      limitations: a.getPlatformLimitations(),
    }));
  }
}

export function createDefaultRegistry(opts: { enableDirectMedia: boolean }): AdapterRegistry {
  return new AdapterRegistry([
    new InternetArchiveAdapter(),
    new WikimediaCommonsAdapter(),
    new VimeoAdapter(),
    new YouTubeAdapter(),
    new FacebookAdapter(),
    new InstagramAdapter(),
    new TikTokAdapter(),
    new XAdapter(),
    new RedditAdapter(),
    new DailymotionAdapter(),
    new PinterestAdapter(),
    new TwitchAdapter(),
    new DirectMediaAdapter(opts.enableDirectMedia),
  ]);
}
