import { mkdir, rename, rm, stat, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Repository, JobRecord, JobPatch } from '@mediaflow/database';
import type { AdapterRegistry, ResolvedFormat, SafeHttpClient } from '@mediaflow/platform-adapters';
import { buildFileName, type JobStatus } from '@mediaflow/shared';
import { CancelledError, ProcessingError, probe, runFfmpeg, type ProbeResult } from './ffmpeg';
import { fetchSourceToFile } from './fetch-source';
import { buildPlan } from './plan';

export interface JobRunnerConfig {
  tempDir: string;
  maxSourceBytes: number;
  /** How long a ready file stays downloadable before cleanup. */
  readyTtlMs: number;
  ffmpegThreads: number;
  /** Wall-clock cap per ffmpeg invocation. */
  ffmpegTimeoutMs: number;
}

export interface Logger {
  log(msg: string): void;
  warn(msg: string): void;
  error(msg: string, err?: unknown): void;
}

/** Job ids are generated server-side (UUID); still, never let one escape tempDir. */
export function jobDir(tempDir: string, jobId: string): string {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(jobId)) throw new Error('Invalid job id');
  return path.join(tempDir, jobId);
}

export async function removeJobDir(tempDir: string, jobId: string): Promise<void> {
  await rm(jobDir(tempDir, jobId), { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}

/** Delete temp job folders older than maxAgeMs (orphans from crashes/restarts). */
export async function sweepTempDir(tempDir: string, maxAgeMs: number, keep: (jobId: string) => boolean = () => false): Promise<number> {
  let removed = 0;
  let entries: string[] = [];
  try {
    entries = await readdir(tempDir);
  } catch {
    return 0;
  }
  const cutoff = Date.now() - maxAgeMs;
  for (const name of entries) {
    try {
      const s = await stat(path.join(tempDir, name));
      if (s.isDirectory() && s.mtimeMs < cutoff && !keep(name)) {
        await rm(path.join(tempDir, name), { recursive: true, force: true });
        removed++;
      }
    } catch {
      /* ignore races */
    }
  }
  return removed;
}

/**
 * Executes one download job end to end:
 *   retrieving → [processing_video | extracting_audio | merging] → preparing → ready
 * Every status/progress update reflects real work: bytes received from the
 * source, ffmpeg's own out_time, or ffprobe verification of the output.
 */
export class JobRunner {
  constructor(
    private readonly repo: Repository,
    private readonly registry: AdapterRegistry,
    private readonly http: SafeHttpClient,
    private readonly cfg: JobRunnerConfig,
    private readonly logger: Logger = { log: console.log, warn: console.warn, error: console.error },
  ) {}

  async run(jobId: string, signal: AbortSignal): Promise<JobRecord | null> {
    const job = await this.repo.getJob(jobId);
    if (!job) return null;
    if (job.status !== 'queued') return job; // already handled (e.g. cancelled while queued)

    const dir = jobDir(this.cfg.tempDir, jobId);
    const reporter = this.reporter(jobId);
    const report = reporter.update;
    try {
      const media = await this.repo.getMedia(job.mediaId);
      if (!media) throw new ProcessingError('media missing', 'This analysis has expired. Analyze the link again.');
      const format = media.analysis.formats.find((f) => f.id === job.formatId);
      if (!format || format.availability !== 'available') {
        throw new ProcessingError('format missing', 'That format is no longer available. Analyze the link again.');
      }
      if (format.expiresAt && new Date(format.expiresAt) <= new Date()) {
        throw new ProcessingError('source expired', "The platform's download link has expired. Analyze the link again.");
      }
      const adapter = this.registry.get(media.platform);
      if (!adapter) throw new ProcessingError('adapter missing', 'This platform is no longer supported.');

      await mkdir(dir, { recursive: true });

      // ── 1. Retrieve authorized source bytes ──
      await report('retrieving', { progress: 0, bytesDownloaded: 0 }, true);
      const sources = format.processing === 'merge' ? format.sources.slice(0, 2) : format.sources.slice(0, 1);
      const allTotalsKnown = sources.every((s) => s.expectedBytes);
      const plannedTotal = allTotalsKnown ? sources.reduce((a, s) => a + s.expectedBytes!, 0) : undefined;
      const inputs: string[] = [];
      let doneBytes = 0;
      for (const [i, src] of sources.entries()) {
        const file = path.join(dir, `input-${i}`);
        const got = await fetchSourceToFile(this.http, src.url, file, {
          allowedHosts: adapter.fetchHosts,
          maxBytes: this.cfg.maxSourceBytes - doneBytes,
          signal,
          onBytes: (received, total) => {
            const bytesTotal = sources.length === 1 ? total : plannedTotal;
            const bytesDownloaded = doneBytes + received;
            void report('retrieving', {
              bytesDownloaded,
              bytesTotal,
              progress: bytesTotal ? Math.min(1, bytesDownloaded / bytesTotal) : null,
            });
          },
        });
        doneBytes += got;
        inputs.push(file);
      }
      await report('retrieving', { progress: 1, bytesDownloaded: doneBytes, bytesTotal: doneBytes }, true);

      // ── 2. Inspect what we actually received ──
      const probes: ProbeResult[] = [];
      for (const f of inputs) probes.push(await probe(f, signal));
      this.assertStreams(format, probes);

      // ── 3. Process (or pass through untouched) ──
      const output = path.join(dir, `output.${format.ext}`);
      if (format.processing === 'none') {
        await rename(inputs[0], output);
      } else {
        const plan = buildPlan({
          processing: format.processing,
          inputs,
          probes,
          output,
          audioBitrateKbps: format.audioBitrateKbps,
          metadata: {
            title: media.metadata.title,
            artist: media.metadata.creator,
            comment: `Source: ${media.metadata.sourceUrl}`,
          },
        });
        await report(plan.stage, { progress: plan.durationSeconds ? 0 : null }, true);
        await runFfmpeg(plan.args, {
          signal,
          durationSeconds: plan.durationSeconds,
          threads: this.cfg.ffmpegThreads,
          timeoutMs: this.cfg.ffmpegTimeoutMs,
          onProgress: (fraction) => void report(plan.stage, { progress: fraction }),
        });
      }

      // ── 4. Verify the output is a valid media file of the promised kind ──
      await report('preparing', { progress: null }, true);
      const out = await probe(output, signal);
      if (format.kind === 'video' && !out.video) throw new ProcessingError('output missing video', 'Processing produced an invalid video file.');
      if (format.kind === 'audio' && !out.audio) throw new ProcessingError('output missing audio', 'Processing produced an invalid audio file.');
      if (format.processing === 'convert-audio' && out.audio?.codec_name !== 'mp3') {
        throw new ProcessingError('output not mp3', 'Processing produced an invalid MP3 file.');
      }
      for (const f of inputs) await rm(f, { force: true });
      const { size } = await stat(output);
      await reporter.flush();

      const fileName = buildFileName({
        style: job.fileNameStyle,
        title: media.metadata.title,
        platformName: media.metadata.platformName,
        quality: format.label,
        ext: format.ext,
      });
      const now = new Date();
      return await this.repo.updateJob(jobId, {
        status: 'ready',
        progress: 1,
        outputPath: output,
        fileName,
        fileSize: size,
        mimeType: format.mimeType,
        completedAt: now,
        expiresAt: new Date(now.getTime() + this.cfg.readyTtlMs),
        error: undefined,
      });
    } catch (err) {
      await reporter.flush();
      await removeJobDir(this.cfg.tempDir, jobId).catch(() => undefined);
      if (err instanceof CancelledError || signal.aborted) {
        return this.repo.updateJob(jobId, { status: 'cancelled', progress: null, completedAt: new Date() });
      }
      const userMessage = err instanceof ProcessingError ? err.userMessage : 'An unexpected error occurred while processing.';
      this.logger.error(`Job ${jobId} failed: ${(err as Error)?.message ?? err}`, err instanceof ProcessingError ? undefined : err);
      return this.repo.updateJob(jobId, { status: 'failed', progress: null, error: userMessage, completedAt: new Date() });
    }
  }

  private assertStreams(format: ResolvedFormat, probes: ProbeResult[]) {
    const main = probes[0];
    if (format.kind === 'video' && !main.video) {
      throw new ProcessingError('no video stream', 'The source file contains no video stream.');
    }
    const needsAudio = format.kind === 'audio';
    if (needsAudio && !probes.some((p) => p.audio)) {
      throw new ProcessingError('no audio stream', 'This media has no audio track, so audio cannot be extracted.');
    }
  }

  /**
   * Throttled status writer: stage changes are written immediately, progress
   * ticks at most every 500 ms (keeps DB writes low on free tiers).
   */
  private reporter(jobId: string) {
    let last = 0;
    let lastStatus: JobStatus | undefined;
    let pending: Promise<unknown> = Promise.resolve();
    let closed = false;
    const update = (status: JobStatus, patch: JobPatch, force = false): Promise<unknown> => {
      const now = Date.now();
      if (closed || (!force && status === lastStatus && now - last < 500)) return pending;
      last = now;
      lastStatus = status;
      pending = pending.then(() => this.repo.updateJob(jobId, { status, ...patch })).catch((e) => this.logger.warn(`progress write failed: ${e}`));
      return pending;
    };
    /** Wait for queued writes and stop accepting new ones, so the final status can't be overwritten. */
    const flush = async () => {
      closed = true;
      await pending;
    };
    return { update, flush };
  }
}
