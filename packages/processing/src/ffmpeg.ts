import { spawn } from 'node:child_process';

/**
 * FFmpeg/ffprobe binaries: FFMPEG_PATH / FFPROBE_PATH env vars win; otherwise
 * the static builds bundled by the ffmpeg-static / ffprobe-static packages
 * (works on Windows/macOS/Linux and on Render/Railway without apt installs).
 */
export function ffmpegPath(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const p = require('ffmpeg-static') as string | null;
  if (!p) throw new Error('No FFmpeg binary for this platform; set FFMPEG_PATH');
  return p;
}

export function ffprobePath(): string {
  if (process.env.FFPROBE_PATH) return process.env.FFPROBE_PATH;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require('ffprobe-static') as { path: string }).path;
}

export class ProcessingError extends Error {
  constructor(
    message: string,
    /** Safe to show the user. */
    readonly userMessage: string,
  ) {
    super(message);
    this.name = 'ProcessingError';
  }
}

export class CancelledError extends Error {
  constructor() {
    super('Cancelled');
    this.name = 'CancelledError';
  }
}

export interface ProbeStream {
  index: number;
  codec_type: 'video' | 'audio' | 'subtitle' | 'data' | 'attachment';
  codec_name?: string;
  width?: number;
  height?: number;
  channels?: number;
  sample_rate?: string;
  bit_rate?: string;
  disposition?: { attached_pic?: number };
}

export interface ProbeResult {
  durationSeconds?: number;
  formatName?: string;
  sizeBytes?: number;
  streams: ProbeStream[];
  video?: ProbeStream;
  audio?: ProbeStream;
}

/** Run ffprobe on a *local file* (never on a remote URL — see SSRF notes in README). */
export function probe(file: string, signal?: AbortSignal): Promise<ProbeResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffprobePath(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], {
      signal,
      windowsHide: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => reject((e as Error).name === 'AbortError' ? new CancelledError() : e));
    child.on('close', (code) => {
      if (code !== 0) {
        return reject(new ProcessingError(`ffprobe exited ${code}: ${err.slice(0, 500)}`, 'The file is not a valid audio or video file.'));
      }
      try {
        const json = JSON.parse(out) as { format?: { duration?: string; format_name?: string; size?: string }; streams?: ProbeStream[] };
        const streams = json.streams ?? [];
        const duration = Number(json.format?.duration);
        resolve({
          durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : undefined,
          formatName: json.format?.format_name,
          sizeBytes: Number(json.format?.size) || undefined,
          streams,
          // Ignore cover-art "video" streams in audio files.
          video: streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic),
          audio: streams.find((s) => s.codec_type === 'audio'),
        });
      } catch (e) {
        reject(e);
      }
    });
  });
}

export interface FfmpegRunOptions {
  signal?: AbortSignal;
  /** Total media duration, used to turn out_time into a real fraction. */
  durationSeconds?: number;
  /** Called with 0..1 when measurable, or null when duration is unknown. */
  onProgress?: (fraction: number | null) => void;
  threads?: number;
  /** Hard wall-clock limit for this ffmpeg invocation. */
  timeoutMs?: number;
}

/**
 * Run ffmpeg with machine-readable progress on stdout (`-progress pipe:1`).
 * Progress is computed from ffmpeg's own out_time vs. the probed duration —
 * no synthetic percentages.
 */
export function runFfmpeg(args: string[], opts: FfmpegRunOptions = {}): Promise<void> {
  const fullArgs = [
    '-hide_banner',
    '-nostdin',
    '-y',
    '-loglevel',
    'error',
    '-progress',
    'pipe:1',
    '-nostats',
    '-threads',
    String(opts.threads ?? 2),
    ...args,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), fullArgs, { signal: opts.signal, windowsHide: true });
    let stderr = '';
    let buf = '';
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          child.kill('SIGKILL');
          reject(new ProcessingError('ffmpeg timeout', 'Processing took too long and was stopped.'));
        }, opts.timeoutMs)
      : undefined;
    child.stdout.on('data', (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const line of lines) {
        const [k, v] = line.split('=');
        if ((k === 'out_time_us' || k === 'out_time_ms') && opts.onProgress) {
          const secs = Number(v) / 1e6; // both keys are microseconds in modern ffmpeg
          if (opts.durationSeconds && Number.isFinite(secs) && secs >= 0) {
            opts.onProgress(Math.min(0.999, secs / opts.durationSeconds));
          } else opts.onProgress(null);
        }
      }
    });
    child.stderr.on('data', (d) => {
      if (stderr.length < 20_000) stderr += d;
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject((e as Error).name === 'AbortError' ? new CancelledError() : e);
    });
    child.on('close', (code, sig) => {
      clearTimeout(timer);
      if (opts.signal?.aborted) return reject(new CancelledError());
      if (code === 0) {
        opts.onProgress?.(1);
        return resolve();
      }
      reject(new ProcessingError(`ffmpeg exited ${code ?? sig}: ${stderr.slice(-1500)}`, 'Media processing failed.'));
    });
  });
}
