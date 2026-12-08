export * from './adapter';
export * from './formats';
export * from './registry';
export * from './net/ip';
export * from './net/safe-http';
export { InternetArchiveAdapter } from './adapters/internet-archive.adapter';
export { WikimediaCommonsAdapter } from './adapters/wikimedia-commons.adapter';
export { VimeoAdapter } from './adapters/vimeo.adapter';
export { DirectMediaAdapter } from './adapters/direct.adapter';
export { YouTubeAdapter } from './adapters/youtube.adapter';
export { TikTokAdapter } from './adapters/tiktok.adapter';
export { XAdapter } from './adapters/x.adapter';
export { RedditAdapter } from './adapters/reddit.adapter';
export { DailymotionAdapter } from './adapters/dailymotion.adapter';
export { InstagramAdapter, FacebookAdapter } from './adapters/meta.adapters';
export { PinterestAdapter } from './adapters/pinterest.adapter';
export { TwitchAdapter } from './adapters/twitch.adapter';

/** Strip server-only fields before sending formats to the browser. */
export function toPublicFormat<T extends { sources?: unknown; hasAudio?: unknown; hasVideo?: unknown; sourceAudioKbps?: unknown; losslessAudio?: unknown; expiresAt?: unknown }>(
  f: T,
): Omit<T, 'sources' | 'hasAudio' | 'hasVideo' | 'sourceAudioKbps' | 'losslessAudio' | 'expiresAt'> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { sources, hasAudio, hasVideo, sourceAudioKbps, losslessAudio, expiresAt, ...rest } = f;
  return rest;
}
