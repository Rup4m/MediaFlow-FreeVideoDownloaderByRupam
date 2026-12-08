/**
 * Shared media + platform contracts used by the web app, API and worker.
 *
 * Rule of thumb: every field here must come from a real platform response or
 * from a real measurement (HTTP Content-Length, ffprobe). Optional fields stay
 * `undefined` when the source does not supply them — never fill in guesses.
 */

export type PlatformId =
  | 'internet-archive'
  | 'wikimedia-commons'
  | 'vimeo'
  | 'direct'
  | 'youtube'
  | 'facebook'
  | 'instagram'
  | 'tiktok'
  | 'x'
  | 'reddit'
  | 'dailymotion'
  | 'pinterest'
  | 'twitch';

/**
 * - supported: metadata + downloads work through an authorized/public channel.
 * - requires-configuration: an official API exists but needs operator credentials.
 * - metadata-only: we can show public oEmbed/API metadata, but the platform
 *   offers no permitted download channel for third-party apps.
 * - unsupported: URL is recognised but no permitted integration exists.
 */
export type CapabilityStatus = 'supported' | 'requires-configuration' | 'metadata-only' | 'unsupported';

export interface DownloadCapability {
  status: CapabilityStatus;
  metadata: boolean;
  video: boolean;
  audio: boolean;
  /** Human-readable explanation shown to users. */
  summary: string;
}

export interface PlatformInfo {
  id: PlatformId;
  name: string;
  /** Example host names, for display only. */
  domains: string[];
  capability: DownloadCapability;
  limitations: string[];
}

export type FormatKind = 'video' | 'audio';

/**
 * What the backend must do to produce this option.
 * - none:          deliver the source file byte-for-byte
 * - remux:         change container only (stream copy, no quality change)
 * - merge:         combine separate video + audio streams (stream copy when compatible)
 * - transcode:     re-encode video to H.264/AAC MP4 (explicit, slower)
 * - extract-audio: copy the original audio stream out of a video container
 * - convert-audio: encode audio to MP3 at a chosen bitrate
 */
export type ProcessingKind = 'none' | 'remux' | 'merge' | 'transcode' | 'extract-audio' | 'convert-audio';

export interface MediaFormat {
  id: string;
  kind: FormatKind;
  /** e.g. "1080p Full HD", "MP3 192 kbps", "Original audio" */
  label: string;
  /** Output container / extension without dot, e.g. "mp4", "webm", "mp3" */
  ext: string;
  mimeType: string;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  /** Output audio bitrate in kbps for audio options (target, for conversions). */
  audioBitrateKbps?: number;
  /** Total bitrate in kbps where known. */
  bitrateKbps?: number;
  sizeBytes?: number;
  /** true when sizeBytes is derived (bitrate × duration) rather than reported. */
  sizeIsEstimate: boolean;
  processing: ProcessingKind;
  /** Is this the source's original upload (vs. a platform-provided derivative or our conversion)? */
  isOriginal: boolean;
  availability: 'available' | 'unavailable';
  unavailableReason?: string;
  /** Extra honesty notes, e.g. "Re-encoded — not higher quality than the source". */
  notes: string[];
}

export interface MediaMetadata {
  platform: PlatformId;
  platformName: string;
  sourceUrl: string;
  /** Platform-specific stable identifier (video id, file title, item id). */
  externalId: string;
  title: string;
  creator?: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  license?: string;
  description?: string;
}

/** What the API returns from POST /api/media/analyze and GET /api/media/:id */
export interface MediaAnalysis {
  mediaId: string;
  metadata: MediaMetadata;
  capability: DownloadCapability;
  limitations: string[];
  formats: MediaFormat[];
  /** Notes about the analysis itself (e.g. "item has 12 files, showing the first"). */
  notes: string[];
  analyzedAt: string;
  expiresAt: string;
}

export interface DetectResult {
  supportedUrl: boolean;
  platform?: { id: PlatformId; name: string; capability: DownloadCapability };
  normalizedUrl?: string;
  message?: string;
}
