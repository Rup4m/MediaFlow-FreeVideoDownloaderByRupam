import { PlatformError, type AdapterContext, type AuthorizationContext, type UrlValidation } from '../adapter';
import { metadataOnly, positiveNumber, unsupported } from './base';
import { MetadataOnlyAdapter } from './oembed-base';

interface HelixList<T> {
  data?: T[];
}

/**
 * Twitch — Helix API (app access token via client-credentials) for VOD and
 * clip metadata. The Helix API has no download endpoint for third parties;
 * streamers can download their own VODs from the Creator Dashboard.
 */
export class TwitchAdapter extends MetadataOnlyAdapter {
  readonly id = 'twitch' as const;
  readonly pageHosts = ['twitch.tv', 'www.twitch.tv', 'm.twitch.tv', 'clips.twitch.tv'];
  readonly fetchHosts = ['api.twitch.tv', 'id.twitch.tv'];
  private token?: { value: string; expiresAt: number };

  getPlatformName() {
    return 'Twitch';
  }

  validateUrl(url: URL): UrlValidation {
    const vod = url.pathname.match(/^\/videos\/(\d{5,15})/);
    if (vod) return { valid: true, externalId: `v:${vod[1]}`, normalizedUrl: `https://www.twitch.tv/videos/${vod[1]}` };
    const clip =
      url.hostname === 'clips.twitch.tv' ? url.pathname.match(/^\/([A-Za-z0-9_-]{5,100})/) : url.pathname.match(/^\/[A-Za-z0-9_]{2,25}\/clip\/([A-Za-z0-9_-]{5,100})/);
    if (clip) return { valid: true, externalId: `c:${clip[1]}`, normalizedUrl: `https://clips.twitch.tv/${clip[1]}` };
    return { valid: false, reason: 'Use a twitch.tv/videos/<id> or clip link. Live streams are not supported.' };
  }

  getDownloadCapability(auth: AuthorizationContext) {
    const reason = "Twitch's API doesn't offer VOD or clip downloads to third-party apps. Streamers can download their own VODs from the Twitch dashboard.";
    return auth.twitchClientId && auth.twitchClientSecret
      ? metadataOnly(reason)
      : unsupported(`${reason} Metadata preview needs Twitch API credentials configured by the server operator.`);
  }

  getPlatformLimitations() {
    return ['VOD and clip metadata only (requires operator Twitch API credentials).', 'Live streams, subscriber-only VODs and downloads are not supported.'];
  }

  private async appToken(ctx: AdapterContext): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const { twitchClientId: id, twitchClientSecret: secret } = ctx.auth;
    const body = new URLSearchParams({ client_id: id!, client_secret: secret!, grant_type: 'client_credentials' });
    // Token endpoint takes POST; SafeHttpClient is GET/HEAD-only, so use query params (also accepted by id.twitch.tv)
    // via fetch restricted to the fixed, trusted id.twitch.tv host.
    const res = await fetch(`https://id.twitch.tv/oauth2/token?${body}`, { method: 'POST', signal: ctx.signal });
    if (!res.ok) throw new PlatformError('NOT_CONFIGURED', 'Twitch API credentials were rejected.', 502);
    const json = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: json.access_token, expiresAt: Date.now() + json.expires_in * 1000 };
    return json.access_token;
  }

  protected async fetchMetadata(v: UrlValidation, ctx: AdapterContext) {
    const token = await this.appToken(ctx);
    const headers = { authorization: `Bearer ${token}`, 'client-id': ctx.auth.twitchClientId! };
    const [kind, id] = v.externalId!.split(':');
    if (kind === 'v') {
      const r = await ctx.http.getJson<HelixList<{ title: string; user_name: string; thumbnail_url: string; duration: string }>>(
        `https://api.twitch.tv/helix/videos?id=${encodeURIComponent(id)}`,
        { allowedHosts: this.fetchHosts, signal: ctx.signal, headers },
      );
      const vid = r.data?.[0];
      if (!vid) throw new PlatformError('NOT_FOUND', 'That Twitch video was not found (it may be deleted or subscriber-only).', 404);
      const d = vid.duration.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
      const secs = d ? Number(d[1] ?? 0) * 3600 + Number(d[2] ?? 0) * 60 + Number(d[3] ?? 0) : undefined;
      return {
        title: vid.title || 'Twitch video',
        creator: vid.user_name,
        thumbnailUrl: vid.thumbnail_url?.replace('%{width}', '640').replace('%{height}', '360') || undefined,
        durationSeconds: positiveNumber(secs),
      };
    }
    const r = await ctx.http.getJson<HelixList<{ title: string; broadcaster_name: string; thumbnail_url: string; duration: number }>>(
      `https://api.twitch.tv/helix/clips?id=${encodeURIComponent(id)}`,
      { allowedHosts: this.fetchHosts, signal: ctx.signal, headers },
    );
    const clip = r.data?.[0];
    if (!clip) throw new PlatformError('NOT_FOUND', 'That Twitch clip was not found.', 404);
    return { title: clip.title || 'Twitch clip', creator: clip.broadcaster_name, thumbnailUrl: clip.thumbnail_url, durationSeconds: positiveNumber(clip.duration) };
  }
}
