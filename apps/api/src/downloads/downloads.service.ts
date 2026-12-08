import { BadRequestException, ConflictException, HttpException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { HistoryRecord, JobRecord, Repository } from '@mediaflow/database';
import { removeJobDir } from '@mediaflow/processing';
import {
  ACTIVE_JOB_STATUSES,
  contentDisposition,
  type CreateDownloadRequest,
  type DownloadHistoryDto,
  type DownloadJobDto,
  type FormatKind,
  type PlatformId,
} from '@mediaflow/shared';
import type { Response } from 'express';
import type { AppConfig } from '../config';
import { signDownload, verifyDownload } from '../common/download-token';
import { CONFIG, JOB_QUEUE, REPOSITORY } from '../core/tokens';
import type { JobQueue } from './queue/queue';

@Injectable()
export class DownloadsService {
  private readonly logger = new Logger('Downloads');

  constructor(
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(REPOSITORY) private readonly repo: Repository,
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
  ) {}

  async create(sessionId: string, kind: FormatKind, req: CreateDownloadRequest): Promise<DownloadJobDto> {
    const media = await this.repo.getMedia(req.mediaId);
    if (!media || media.expiresAt <= new Date()) {
      throw new NotFoundException({ message: 'This analysis has expired. Analyze the link again.', code: 'ANALYSIS_EXPIRED' });
    }
    const format = media.analysis.formats.find((f) => f.id === req.formatId);
    if (!format) throw new NotFoundException({ message: 'That format does not exist for this media.', code: 'FORMAT_NOT_FOUND' });
    if (format.kind !== kind) {
      throw new BadRequestException({ message: `That is ${format.kind === 'audio' ? 'an audio' : 'a video'} format.`, code: 'WRONG_KIND' });
    }
    if (format.availability !== 'available') {
      throw new ConflictException({ message: format.unavailableReason ?? 'That format is not available.', code: 'FORMAT_UNAVAILABLE' });
    }
    const active = await this.repo.countJobsWithStatus(ACTIVE_JOB_STATUSES, sessionId);
    if (active >= this.cfg.maxActiveJobsPerSession) {
      throw new HttpException(
        { message: `You already have ${active} downloads in progress. Wait for one to finish.`, code: 'TOO_MANY_ACTIVE' },
        429,
      );
    }

    const job = await this.repo.createJob({
      id: randomUUID(),
      sessionId,
      mediaId: media.id,
      platform: media.platform,
      title: media.title,
      thumbnail: media.thumbnail,
      kind,
      formatId: format.id,
      format: format.ext,
      quality: format.label,
      fileNameStyle: req.fileNameStyle ?? 'title-quality',
      status: 'queued',
      // Generous upper bound; the runner sets the real ready-TTL on completion.
      expiresAt: new Date(Date.now() + this.cfg.ffmpegTimeoutMs + this.cfg.readyTtlMs + 60 * 60_000),
    });
    await this.queue.enqueue(job.id);
    return this.toDto(job);
  }

  async retry(sessionId: string, jobId: string): Promise<DownloadJobDto> {
    const old = await this.getOwned(sessionId, jobId);
    if (!['failed', 'cancelled', 'expired', 'delivered'].includes(old.status)) {
      throw new ConflictException({ message: 'Only finished, failed or cancelled downloads can be retried.', code: 'NOT_RETRYABLE' });
    }
    return this.create(sessionId, old.kind, { mediaId: old.mediaId, formatId: old.formatId, fileNameStyle: old.fileNameStyle });
  }

  async list(sessionId: string): Promise<DownloadJobDto[]> {
    const jobs = await this.repo.listJobs(sessionId, 50);
    return jobs.map((j) => this.toDto(j));
  }

  async status(sessionId: string, jobId: string): Promise<DownloadJobDto> {
    return this.toDto(await this.getOwned(sessionId, jobId));
  }

  /** Cancel an active job, or discard a ready one (deletes its temp file). */
  async cancel(sessionId: string, jobId: string): Promise<DownloadJobDto> {
    const job = await this.getOwned(sessionId, jobId);
    if ((ACTIVE_JOB_STATUSES as string[]).includes(job.status)) {
      await this.queue.cancel(jobId);
    } else if (job.status === 'ready') {
      await removeJobDir(this.cfg.tempDir, jobId);
      await this.repo.updateJob(jobId, { status: 'cancelled', outputPath: undefined });
    }
    return this.toDto((await this.repo.getJob(jobId)) ?? job);
  }

  async history(sessionId: string): Promise<DownloadHistoryDto[]> {
    const rows = await this.repo.listHistory(sessionId, 200);
    return rows.map((h) => ({
      id: h.id,
      jobId: h.jobId,
      platform: h.platform as PlatformId,
      title: h.title,
      kind: h.kind,
      format: h.format,
      quality: h.quality,
      fileSize: h.fileSize,
      sourceUrl: h.sourceUrl,
      downloadedAt: h.downloadedAt.toISOString(),
    }));
  }

  async deleteHistory(sessionId: string, id: string) {
    if (!(await this.repo.deleteHistory(sessionId, id))) throw new NotFoundException({ message: 'History entry not found.' });
  }

  async clearHistory(sessionId: string) {
    return { deleted: await this.repo.clearHistory(sessionId) };
  }

  /**
   * Stream the finished file to the browser. Authorization is the signed,
   * short-lived token (works for plain navigations / <a download>).
   * "delivered" means the server wrote every byte to the socket — not that
   * the browser saved it; the UI words it accordingly.
   */
  async sendFile(jobId: string, exp: string | undefined, sig: string | undefined, res: Response): Promise<void> {
    if (!verifyDownload(this.cfg.downloadTokenSecret, jobId, exp, sig)) {
      throw new HttpException({ message: 'This download link is invalid or has expired.', code: 'BAD_TOKEN' }, 403);
    }
    const job = await this.repo.getJob(jobId);
    if (!job || !job.outputPath || !['ready', 'delivered'].includes(job.status)) {
      throw new NotFoundException({ message: 'This file is no longer available. Start the download again.', code: 'FILE_GONE' });
    }
    // Defense in depth: the output must live inside TEMP_DIR/<jobId>/.
    const resolved = path.resolve(job.outputPath);
    if (!resolved.startsWith(path.join(this.cfg.tempDir, jobId) + path.sep)) {
      this.logger.error(`Refusing to serve path outside temp dir for job ${jobId}`);
      throw new NotFoundException({ message: 'File not found.' });
    }
    let size: number;
    try {
      size = (await stat(resolved)).size;
    } catch {
      throw new NotFoundException({ message: 'This file is no longer available. Start the download again.', code: 'FILE_GONE' });
    }

    res.setHeader('Content-Type', job.mimeType ?? 'application/octet-stream');
    res.setHeader('Content-Length', String(size));
    res.setHeader('Content-Disposition', contentDisposition(job.fileName ?? `download.${job.format}`));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const stream = createReadStream(resolved);
    stream.on('error', (e) => {
      this.logger.error(`Read error for job ${jobId}: ${e.message}`);
      res.destroy(e);
    });
    res.on('finish', () => void this.onDelivered(job));
    stream.pipe(res);
  }

  private async onDelivered(job: JobRecord) {
    try {
      if (job.status === 'ready') {
        await this.repo.updateJob(job.id, { status: 'delivered' });
        const media = await this.repo.getMedia(job.mediaId);
        const entry: HistoryRecord = {
          id: randomUUID(),
          sessionId: job.sessionId,
          jobId: job.id,
          platform: job.platform,
          title: job.title,
          kind: job.kind,
          format: job.format,
          quality: job.quality,
          fileSize: job.fileSize,
          sourceUrl: media?.sourceUrl ?? '',
          downloadedAt: new Date(),
        };
        await this.repo.addHistory(entry);
        // Keep the file briefly (lets the browser retry an interrupted save), then delete.
        await this.repo.updateJob(job.id, { expiresAt: new Date(Date.now() + this.cfg.deliveryGraceMs) });
        setTimeout(() => void this.expireJob(job.id), this.cfg.deliveryGraceMs).unref();
      }
    } catch (e) {
      this.logger.warn(`post-delivery bookkeeping failed: ${(e as Error).message}`);
    }
  }

  async expireJob(jobId: string) {
    await removeJobDir(this.cfg.tempDir, jobId).catch(() => undefined);
    const j = await this.repo.getJob(jobId);
    if (j && (j.status === 'ready' || j.status === 'delivered')) {
      await this.repo.updateJob(jobId, { status: j.status === 'ready' ? 'expired' : 'delivered', outputPath: undefined });
    }
  }

  async getOwned(sessionId: string, jobId: string): Promise<JobRecord> {
    const job = await this.repo.getJob(jobId);
    // Same 404 for "not yours" and "doesn't exist" — no enumeration.
    if (!job || job.sessionId !== sessionId) throw new NotFoundException({ message: 'Download not found.', code: 'JOB_NOT_FOUND' });
    return job;
  }

  toDto(j: JobRecord): DownloadJobDto {
    let downloadUrl: string | undefined;
    if (j.status === 'ready' || (j.status === 'delivered' && j.outputPath)) {
      const exp = Math.min(Date.now() + this.cfg.downloadTokenTtlMs, j.expiresAt.getTime());
      const sig = signDownload(this.cfg.downloadTokenSecret, j.id, exp);
      downloadUrl = `/api/downloads/${j.id}/file?exp=${exp}&sig=${sig}`;
    }
    return {
      id: j.id,
      mediaId: j.mediaId,
      platform: j.platform as PlatformId,
      title: j.title,
      thumbnailUrl: j.thumbnail,
      kind: j.kind,
      formatId: j.formatId,
      formatLabel: j.quality,
      ext: j.format,
      status: j.status,
      progress: j.progress,
      bytesDownloaded: j.bytesDownloaded,
      bytesTotal: j.bytesTotal,
      fileName: j.fileName,
      fileSize: j.fileSize,
      mimeType: j.mimeType,
      error: j.error,
      createdAt: j.createdAt.toISOString(),
      updatedAt: j.updatedAt.toISOString(),
      completedAt: j.completedAt?.toISOString(),
      expiresAt: j.expiresAt.toISOString(),
      downloadUrl,
    };
  }
}
