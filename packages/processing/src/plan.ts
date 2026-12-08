import type { ProcessingKind } from '@mediaflow/shared';
import { ProcessingError, type ProbeResult } from './ffmpeg';

export interface PlanInput {
  processing: Exclude<ProcessingKind, 'none'>;
  /** Local input files: [combined] or [video, audio] for merge. */
  inputs: string[];
  probes: ProbeResult[];
  output: string;
  /** Target MP3 bitrate (convert-audio). */
  audioBitrateKbps?: number;
  metadata?: { title?: string; artist?: string; comment?: string };
}

export interface Plan {
  args: string[];
  /** Duration used for progress (seconds). */
  durationSeconds?: number;
  /** For the UI/status: which pipeline stage this is. */
  stage: 'processing_video' | 'extracting_audio' | 'merging';
  /** Whether any stream is re-encoded (explains CPU usage / logs). */
  reencodes: boolean;
}

// Codecs that MP4 can hold as-is.
const MP4_VIDEO_COPY = new Set(['h264', 'hevc']);
const MP4_AUDIO_COPY = new Set(['aac', 'mp3']);

// Containers for stream-copied audio, keyed by probed codec.
const AUDIO_COPY_EXT: Record<string, string[]> = {
  aac: ['m4a'],
  mp3: ['mp3'],
  opus: ['opus', 'ogg'],
  vorbis: ['ogg'],
  flac: ['flac'],
};

function metadataArgs(m: PlanInput['metadata']): string[] {
  const out: string[] = [];
  // Strip control chars; ffmpeg passes these as plain argv (no shell), so no injection risk.
  // eslint-disable-next-line no-control-regex
  const clean = (s: string) => s.replace(/[\u0000-\u001f]/g, ' ').slice(0, 250);
  if (m?.title) out.push('-metadata', `title=${clean(m.title)}`);
  if (m?.artist) out.push('-metadata', `artist=${clean(m.artist)}`);
  if (m?.comment) out.push('-metadata', `comment=${clean(m.comment)}`);
  return out;
}

/** Keep the source resolution; only round odd dimensions down to even (required by yuv420p). Never upscales. */
const EVEN_DIMENSIONS = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';

function x264Args(): string[] {
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-vf', EVEN_DIMENSIONS];
}

export function buildPlan(p: PlanInput): Plan {
  const [first] = p.probes;
  const duration = p.probes.map((x) => x.durationSeconds).find((d) => d !== undefined);

  switch (p.processing) {
    case 'remux':
    case 'transcode': {
      if (!first.video) throw new ProcessingError('no video stream', 'The source has no video stream.');
      const vCopy = p.processing === 'remux' && MP4_VIDEO_COPY.has(first.video.codec_name ?? '');
      const aCopy = !first.audio || MP4_AUDIO_COPY.has(first.audio.codec_name ?? '');
      const args = ['-i', p.inputs[0], '-map', '0:v:0', '-map', '0:a:0?'];
      args.push(...(vCopy ? ['-c:v', 'copy'] : x264Args()));
      if (first.audio) args.push(...(aCopy && p.processing === 'remux' ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k']));
      args.push('-movflags', '+faststart', '-map_metadata', '0', ...metadataArgs(p.metadata), p.output);
      return { args, durationSeconds: duration, stage: 'processing_video', reencodes: !vCopy || (!!first.audio && !aCopy) };
    }

    case 'merge': {
      const [v, a] = p.probes;
      if (!v?.video) throw new ProcessingError('no video stream', 'The video stream is missing.');
      if (!a?.audio) throw new ProcessingError('no audio stream', 'The audio stream is missing.');
      const vCopy = MP4_VIDEO_COPY.has(v.video.codec_name ?? '');
      const aCopy = MP4_AUDIO_COPY.has(a.audio.codec_name ?? '');
      const args = ['-i', p.inputs[0], '-i', p.inputs[1], '-map', '0:v:0', '-map', '1:a:0'];
      args.push(...(vCopy ? ['-c:v', 'copy'] : x264Args()));
      args.push(...(aCopy ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '160k']));
      args.push('-shortest', '-movflags', '+faststart', ...metadataArgs(p.metadata), p.output);
      return { args, durationSeconds: v.durationSeconds ?? a.durationSeconds, stage: 'merging', reencodes: !vCopy || !aCopy };
    }

    case 'extract-audio': {
      if (!first.audio) throw new ProcessingError('no audio', 'This media has no audio track.');
      const codec = first.audio.codec_name ?? '';
      const ext = p.output.split('.').pop()!.toLowerCase();
      if (!AUDIO_COPY_EXT[codec]?.includes(ext)) {
        throw new ProcessingError(
          `audio codec ${codec} cannot be copied into .${ext}`,
          'The audio track differs from what the platform reported. Choose an MP3 option instead.',
        );
      }
      const args = ['-i', p.inputs[0], '-map', '0:a:0', '-vn', '-c:a', 'copy'];
      if (ext === 'm4a') args.push('-movflags', '+faststart');
      args.push('-map_metadata', '0', ...metadataArgs(p.metadata), p.output);
      return { args, durationSeconds: duration, stage: 'extracting_audio', reencodes: false };
    }

    case 'convert-audio': {
      if (!first.audio) throw new ProcessingError('no audio', 'This media has no audio track.');
      const kbps = p.audioBitrateKbps ?? 192;
      const args = ['-i', p.inputs[0], '-map', '0:a:0', '-vn', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`];
      // MP3 supports at most 2 channels and 48 kHz.
      if ((first.audio.channels ?? 2) > 2) args.push('-ac', '2');
      if (Number(first.audio.sample_rate ?? 0) > 48_000) args.push('-ar', '48000');
      args.push('-map_metadata', '0', '-id3v2_version', '3', '-write_id3v1', '1', ...metadataArgs(p.metadata), p.output);
      return { args, durationSeconds: duration, stage: 'extracting_audio', reencodes: true };
    }
  }
}
