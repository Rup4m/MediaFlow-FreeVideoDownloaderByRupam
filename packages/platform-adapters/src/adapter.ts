import type { DownloadCapability, MediaFormat, MediaMetadata, PlatformId } from '@mediaflow/shared';
import type { HostPattern, SafeHttpClient } from './net/safe-http';

/** Operator-supplied credentials for official APIs. Never sent to the browser. */
export interface AuthorizationContext {
  vimeoAccessToken?: string;
  metaOEmbedToken?: string; // "{app-id}|{client-token}" for Instagram/Facebook oEmbed
  twitchClientId?: string;
  twitchClientSecret?: string;
}

export interface AdapterLimits {
  /** Sources larger than this are listed but marked unavailable. */
  maxSourceBytes: number;
  /** Highest source height we will re-encode to MP4. */
  maxTranscodeHeight: number;
  /** Longest media (seconds) we will re-encode. */
  maxTranscodeSeconds: number;
}

export interface AdapterContext {
  http: SafeHttpClient;
  auth: AuthorizationContext;
  limits: AdapterLimits;
  signal?: AbortSignal;
}

/** A concrete remote stream the backend may fetch to build a format. */
export interface SourceStream {
  url: string;
  role: 'combined' | 'video' | 'audio';
  expectedBytes?: number;
  mimeType?: string;
}

/**
 * MediaFormat plus server-only fields. `sources` is stripped before any
 * response is sent to the browser.
 */
export interface ResolvedFormat extends MediaFormat {
  sources: SourceStream[];
  /** Whether the source is known to have an audio stream (undefined = unknown). */
  hasAudio?: boolean;
  hasVideo?: boolean;
  /** Source audio bitrate in kbps, when the platform reports it. */
  sourceAudioKbps?: number;
  /** Lossless source audio (FLAC/WAV/ALAC/AIFF). */
  losslessAudio?: boolean;
  /** Signed source links (e.g. Vimeo) expire; analysis must expire with them. */
  expiresAt?: string;
}

export interface ResolvedMetadata {
  metadata: MediaMetadata;
  /** Adapter-private data passed back into getAvailableFormats. */
  internal?: unknown;
  notes?: string[];
}

export interface UrlValidation {
  valid: boolean;
  normalizedUrl?: string;
  externalId?: string;
  reason?: string;
}

export interface PlatformAdapter {
  readonly id: PlatformId;
  /** Hosts that identify this platform's page URLs. */
  readonly pageHosts: readonly HostPattern[];
  /** Hosts the backend may contact for API calls and media bytes. */
  readonly fetchHosts: readonly HostPattern[];

  getPlatformName(): string;
  canHandle(url: URL): boolean;
  validateUrl(url: URL): UrlValidation;
  getMediaMetadata(url: URL, ctx: AdapterContext): Promise<ResolvedMetadata>;
  getAvailableFormats(resolved: ResolvedMetadata, ctx: AdapterContext): Promise<ResolvedFormat[]>;
  getDownloadCapability(auth: AuthorizationContext): DownloadCapability;
  getPlatformLimitations(): string[];
}

export type PlatformErrorCode =
  | 'UNSUPPORTED_URL'
  | 'INVALID_URL'
  | 'NOT_FOUND'
  | 'PRIVATE_OR_RESTRICTED'
  | 'NOT_CONFIGURED'
  | 'NOT_PERMITTED'
  | 'UPSTREAM_ERROR'
  | 'NO_MEDIA';

/** User-presentable error. `message` must be safe to show in the UI. */
export class PlatformError extends Error {
  constructor(
    readonly code: PlatformErrorCode,
    message: string,
    readonly httpStatus = 422,
  ) {
    super(message);
    this.name = 'PlatformError';
  }
}

/** Matches a URL host against page host patterns (apex + www handled by listing both). */
export function hostIn(url: URL, hosts: readonly string[]): boolean {
  const h = url.hostname.toLowerCase();
  return hosts.some((p) => (p.startsWith('*.') ? h.endsWith(p.slice(1)) : h === p));
}
