import { formatBytes, resolutionLabel, type MediaMetadata } from '@mediaflow/shared';
import type { AdapterLimits, ResolvedFormat } from './adapter';

/** Normalised codec names → what we display. */
export function normalizeCodec(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const c = raw.toLowerCase().trim();
  if (/^(avc1|avc|h\.?264)/.test(c)) return 'H.264';
  if (/^(hev1|hvc1|hevc|h\.?265)/.test(c)) return 'H.265';
  if (/^(vp09|vp9)/.test(c)) return 'VP9';
  if (/^vp8/.test(c)) return 'VP8';
  if (/^(av01|av1)/.test(c)) return 'AV1';
  if (/^theora/.test(c)) return 'Theora';
  if (/^(mp4v|mpeg4)/.test(c)) return 'MPEG-4 Part 2';
  if (/^(mp4a|aac)/.test(c)) return 'AAC';
  if (/^opus/.test(c)) return 'Opus';
  if (/^vorbis/.test(c)) return 'Vorbis';
  if (/^(mp3|mpeg layer 3|mp4a\.40\.34|mp4a\.6b)/.test(c)) return 'MP3';
  if (/^flac/.test(c)) return 'FLAC';
  if (/^(pcm|wav)/.test(c)) return 'PCM';
  return undefined; // unknown → don't claim anything
}

/** Parse `video/webm; codecs="vp9, opus"` into container + codecs. */
export function parseMimeCodecs(type: string): { mime: string; video?: string; audio?: string; codecs: string[] } {
  const [mime, ...params] = type.split(';').map((s) => s.trim());
  const codecParam = params.find((p) => p.toLowerCase().startsWith('codecs='));
  const codecs = codecParam
    ? codecParam
        .slice(7)
        .replace(/["']/g, '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  let video: string | undefined;
  let audio: string | undefined;
  for (const c of codecs) {
    const n = normalizeCodec(c);
    if (!n) continue;
    if (['AAC', 'Opus', 'Vorbis', 'MP3', 'FLAC', 'PCM'].includes(n)) audio ??= n;
    else video ??= n;
  }
  return { mime: mime.toLowerCase(), video, audio, codecs };
}

const AUDIO_COPY_CONTAINERS: Record<string, { ext: string; mime: string }> = {
  AAC: { ext: 'm4a', mime: 'audio/mp4' },
  MP3: { ext: 'mp3', mime: 'audio/mpeg' },
  Opus: { ext: 'opus', mime: 'audio/ogg' },
  Vorbis: { ext: 'ogg', mime: 'audio/ogg' },
  FLAC: { ext: 'flac', mime: 'audio/flac' },
};

export const MP3_BITRATES = [128, 192, 256, 320] as const;

function estimateBytes(kbps: number, seconds: number | undefined): number | undefined {
  if (!seconds || !Number.isFinite(seconds)) return undefined;
  return Math.round((kbps * 1000 * seconds) / 8);
}

function isMp4Compatible(f: ResolvedFormat): boolean {
  return f.videoCodec === 'H.264' && (f.audioCodec === undefined ? f.hasAudio === false : ['AAC', 'MP3'].includes(f.audioCodec));
}

/**
 * Apply server limits to native formats and add the derived options we can
 * *legitimately* produce with FFmpeg from them:
 *  - MP4 at the same resolution (remux if codecs allow, otherwise re-encode)
 *  - the original audio track (stream copy) when its codec is known
 *  - MP3 at bitrates that do not exceed the source's audio quality
 *
 * Nothing here invents a resolution or bitrate the source does not have.
 */
export function deriveFormats(native: ResolvedFormat[], meta: MediaMetadata, limits: AdapterLimits): {
  formats: ResolvedFormat[];
  notes: string[];
} {
  const notes: string[] = [];
  const duration = meta.durationSeconds;

  const sourceTooBig = (f: ResolvedFormat) => {
    const bytes = f.sources.reduce((sum, s) => sum + (s.expectedBytes ?? 0), 0) || f.sizeBytes || 0;
    return bytes > limits.maxSourceBytes;
  };

  const natives = native.map((f) => {
    if (f.availability === 'available' && sourceTooBig(f)) {
      return {
        ...f,
        availability: 'unavailable' as const,
        unavailableReason: `Larger than this server's ${formatBytes(limits.maxSourceBytes)} processing limit`,
      };
    }
    return f;
  });

  const derived: ResolvedFormat[] = [];
  const videos = natives.filter((f) => f.kind === 'video');

  // ── MP4 options, one per distinct resolution that lacks a native MP4 ──
  const byHeight = new Map<string, ResolvedFormat[]>();
  for (const v of videos) {
    const key = v.height ? String(Math.min(v.height, v.width ?? v.height)) : `unknown:${v.id}`;
    byHeight.set(key, [...(byHeight.get(key) ?? []), v]);
  }
  for (const group of byHeight.values()) {
    if (group.some((g) => g.ext === 'mp4')) continue;
    const candidates = group.filter((g) => g.availability === 'available');
    const remuxable = candidates.find(isMp4Compatible);
    const base =
      remuxable ??
      [...candidates].sort((a, b) => (a.sizeBytes ?? Infinity) - (b.sizeBytes ?? Infinity))[0] ??
      group[0];
    const shortSide = base.height ? Math.min(base.height, base.width ?? base.height) : undefined;
    const common = {
      kind: 'video' as const,
      label: base.label,
      ext: 'mp4',
      mimeType: 'video/mp4',
      width: base.width,
      height: base.height,
      fps: base.fps,
      isOriginal: false,
      sources: base.sources,
      hasAudio: base.hasAudio,
      hasVideo: true,
      expiresAt: base.expiresAt,
    };
    if (remuxable) {
      derived.push({
        ...common,
        id: `mp4-${base.id}`,
        videoCodec: base.videoCodec,
        audioCodec: base.audioCodec,
        sizeBytes: base.sizeBytes,
        sizeIsEstimate: true,
        processing: 'remux',
        availability: base.availability,
        unavailableReason: base.unavailableReason,
        notes: ['Container changed to MP4 without re-encoding — identical quality'],
      });
      continue;
    }
    let unavailableReason = base.availability === 'available' ? undefined : base.unavailableReason;
    if (!unavailableReason && shortSide && shortSide > limits.maxTranscodeHeight) {
      unavailableReason = `MP4 conversion above ${limits.maxTranscodeHeight}p is disabled on this server`;
    }
    if (!unavailableReason && duration && duration > limits.maxTranscodeSeconds) {
      unavailableReason = `MP4 conversion is limited to ${Math.round(limits.maxTranscodeSeconds / 60)} minutes on this server`;
    }
    derived.push({
      ...common,
      id: `mp4-${base.id}`,
      videoCodec: 'H.264',
      audioCodec: base.hasAudio === false ? undefined : 'AAC',
      sizeIsEstimate: true,
      processing: 'transcode',
      availability: unavailableReason ? 'unavailable' : 'available',
      unavailableReason,
      notes: [
        `Re-encoded from ${base.ext.toUpperCase()}${base.videoCodec ? ` (${base.videoCodec})` : ''} — same resolution, not higher quality`,
        'Size is known after processing',
      ],
    });
  }

  // ── Audio ──
  const audioNatives = natives.filter((f) => f.kind === 'audio');
  const avail = (f: ResolvedFormat) => f.availability === 'available';
  const rankAudio = (f: ResolvedFormat) => (f.losslessAudio ? 10_000 : 0) + (f.sourceAudioKbps ?? 0);
  const audioBase =
    [...audioNatives.filter(avail)].sort((a, b) => rankAudio(b) - rankAudio(a))[0] ??
    // Prefer the original upload (best audio). Otherwise use the *smallest* derivative with audio:
    // platform transcodes share one audio encode setting far more often than video, so fetching
    // a 300 MB 1080p file just for its audio track wastes bandwidth. The note names the source used.
    [...videos.filter((v) => avail(v) && v.hasAudio !== false)].sort(
      (a, b) =>
        Number(b.isOriginal) - Number(a.isOriginal) ||
        Number(Boolean(b.audioCodec)) - Number(Boolean(a.audioCodec)) ||
        (a.sizeBytes ?? Infinity) - (b.sizeBytes ?? Infinity),
    )[0];

  if (!audioBase) {
    if (videos.length && videos.every((v) => v.hasAudio === false)) {
      notes.push('This media has no audio track, so audio downloads are not offered.');
    }
  } else {
    const fromVideo = audioBase.kind === 'video';
    const sourceDesc = fromVideo ? `${audioBase.label} ${audioBase.ext.toUpperCase()}` : audioBase.label;

    if (fromVideo && audioBase.audioCodec && AUDIO_COPY_CONTAINERS[audioBase.audioCodec]) {
      const c = AUDIO_COPY_CONTAINERS[audioBase.audioCodec];
      derived.push({
        id: 'audio-original',
        kind: 'audio',
        label: 'Original audio',
        ext: c.ext,
        mimeType: c.mime,
        audioCodec: audioBase.audioCodec,
        audioBitrateKbps: audioBase.sourceAudioKbps,
        sizeBytes: audioBase.sourceAudioKbps ? estimateBytes(audioBase.sourceAudioKbps, duration) : undefined,
        sizeIsEstimate: true,
        processing: 'extract-audio',
        isOriginal: false,
        availability: 'available',
        notes: [`Audio track copied from ${sourceDesc} without re-encoding`],
        sources: audioBase.sources,
        hasAudio: audioBase.hasAudio,
        sourceAudioKbps: audioBase.sourceAudioKbps,
        expiresAt: audioBase.expiresAt,
      });
    }

    const cap = audioBase.losslessAudio ? 320 : audioBase.sourceAudioKbps;
    let bitrates: number[];
    const mp3Notes: string[] = [];
    if (cap) {
      bitrates = MP3_BITRATES.filter((b) => b <= cap * 1.05);
      if (!bitrates.length) {
        bitrates = [128];
        mp3Notes.push(`Source audio is only ~${Math.round(cap)} kbps; converting cannot add quality`);
      }
    } else {
      bitrates = [128, 192, 320];
      mp3Notes.push('Source audio bitrate is not reported — a higher MP3 bitrate cannot exceed source quality');
    }
    for (const kbps of bitrates) {
      // A native MP3 at this bitrate already exists — no need for a conversion.
      if (audioNatives.some((a) => a.audioCodec === 'MP3' && a.sourceAudioKbps && Math.abs(a.sourceAudioKbps - kbps) < 8))
        continue;
      derived.push({
        id: `mp3-${kbps}`,
        kind: 'audio',
        label: `MP3 ${kbps} kbps`,
        ext: 'mp3',
        mimeType: 'audio/mpeg',
        audioCodec: 'MP3',
        audioBitrateKbps: kbps,
        sizeBytes: estimateBytes(kbps, duration),
        sizeIsEstimate: true,
        processing: 'convert-audio',
        isOriginal: false,
        availability: 'available',
        notes: [`Converted from ${sourceDesc}`, ...mp3Notes],
        sources: audioBase.sources,
        hasAudio: audioBase.hasAudio,
        sourceAudioKbps: audioBase.sourceAudioKbps,
        expiresAt: audioBase.expiresAt,
      });
    }
  }

  const all = [...natives, ...derived];
  // Sort: video (by resolution desc, native first), then audio (native, original, mp3 desc).
  const videoRank = (f: ResolvedFormat) => (f.height ? Math.min(f.height, f.width ?? f.height) : 0);
  const procRank = (f: ResolvedFormat) => ({ none: 0, remux: 1, merge: 1, transcode: 2, 'extract-audio': 3, 'convert-audio': 4 })[f.processing];
  all.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'video' ? -1 : 1;
    if (a.kind === 'video') return videoRank(b) - videoRank(a) || procRank(a) - procRank(b);
    return procRank(a) - procRank(b) || (b.audioBitrateKbps ?? b.sourceAudioKbps ?? 0) - (a.audioBitrateKbps ?? a.sourceAudioKbps ?? 0);
  });
  return { formats: all, notes };
}

/** Helper for adapters: build a native (processing: none) video format. */
export function nativeVideo(f: {
  id: string;
  url: string;
  ext: string;
  mimeType: string;
  width?: number;
  height?: number;
  fps?: number;
  videoCodec?: string;
  audioCodec?: string;
  hasAudio?: boolean;
  sizeBytes?: number;
  sizeIsEstimate?: boolean;
  bitrateKbps?: number;
  isOriginal: boolean;
  label?: string;
  notes?: string[];
  expiresAt?: string;
  sourceAudioKbps?: number;
}): ResolvedFormat {
  return {
    id: f.id,
    kind: 'video',
    label: f.label ?? resolutionLabel(f.width, f.height),
    ext: f.ext,
    mimeType: f.mimeType,
    width: f.width,
    height: f.height,
    fps: f.fps,
    videoCodec: f.videoCodec,
    audioCodec: f.audioCodec,
    bitrateKbps: f.bitrateKbps,
    sizeBytes: f.sizeBytes,
    sizeIsEstimate: f.sizeIsEstimate ?? false,
    processing: 'none',
    isOriginal: f.isOriginal,
    availability: 'available',
    notes: f.notes ?? [],
    sources: [{ url: f.url, role: 'combined', expectedBytes: f.sizeIsEstimate ? undefined : f.sizeBytes, mimeType: f.mimeType }],
    hasAudio: f.hasAudio,
    hasVideo: true,
    sourceAudioKbps: f.sourceAudioKbps,
    expiresAt: f.expiresAt,
  };
}

export function nativeAudio(f: {
  id: string;
  url: string;
  ext: string;
  mimeType: string;
  label: string;
  audioCodec?: string;
  sourceAudioKbps?: number;
  lossless?: boolean;
  sizeBytes?: number;
  sizeIsEstimate?: boolean;
  isOriginal: boolean;
  notes?: string[];
}): ResolvedFormat {
  return {
    id: f.id,
    kind: 'audio',
    label: f.label,
    ext: f.ext,
    mimeType: f.mimeType,
    audioCodec: f.audioCodec,
    audioBitrateKbps: f.sourceAudioKbps,
    sizeBytes: f.sizeBytes,
    sizeIsEstimate: f.sizeIsEstimate ?? false,
    processing: 'none',
    isOriginal: f.isOriginal,
    availability: 'available',
    notes: f.notes ?? [],
    sources: [{ url: f.url, role: 'audio', expectedBytes: f.sizeIsEstimate ? undefined : f.sizeBytes, mimeType: f.mimeType }],
    hasAudio: true,
    hasVideo: false,
    sourceAudioKbps: f.sourceAudioKbps,
    losslessAudio: f.lossless,
  };
}

export function safeId(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'f';
}
