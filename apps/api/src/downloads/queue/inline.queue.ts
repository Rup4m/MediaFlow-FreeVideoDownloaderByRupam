import { Logger } from '@nestjs/common';
import type { Repository } from '@mediaflow/database';
import type { JobRunner } from '@mediaflow/processing';
import { ACTIVE_JOB_STATUSES } from '@mediaflow/shared';
import type { JobQueue } from './queue';

/**
 * In-process FIFO queue with a concurrency cap. Keeps CPU/RAM bounded on a
 * single small instance: at most `concurrency` FFmpeg pipelines at once.
 */
export class InlineQueue implements JobQueue {
  readonly mode = 'inline' as const;
  private readonly logger = new Logger('InlineQueue');
  private readonly waiting: string[] = [];
  private readonly running = new Map<string, AbortController>();
  private closed = false;

  constructor(
    private readonly repo: Repository,
    private readonly runner: JobRunner,
    private readonly concurrency: number,
  ) {}

  /** Jobs left mid-flight by a previous process can't resume — mark them failed honestly. */
  async recoverOrphans(): Promise<void> {
    const stale = await this.repo.listJobsWithStatus(ACTIVE_JOB_STATUSES, 500);
    for (const j of stale) {
      await this.repo.updateJob(j.id, { status: 'failed', progress: null, error: 'The server restarted before this job finished. Please retry.' });
    }
    if (stale.length) this.logger.warn(`Marked ${stale.length} interrupted job(s) as failed`);
  }

  async enqueue(jobId: string) {
    this.waiting.push(jobId);
    this.pump();
  }

  async cancel(jobId: string) {
    const i = this.waiting.indexOf(jobId);
    if (i >= 0) {
      this.waiting.splice(i, 1);
      await this.repo.updateJob(jobId, { status: 'cancelled', progress: null, completedAt: new Date() });
      return;
    }
    this.running.get(jobId)?.abort();
  }

  async stats() {
    return { running: this.running.size, waiting: this.waiting.length };
  }

  async close() {
    this.closed = true;
    for (const ac of this.running.values()) ac.abort();
  }

  private pump() {
    while (!this.closed && this.running.size < this.concurrency && this.waiting.length) {
      const jobId = this.waiting.shift()!;
      const ac = new AbortController();
      this.running.set(jobId, ac);
      this.runner
        .run(jobId, ac.signal)
        .catch((e) => this.logger.error(`Job ${jobId} crashed`, (e as Error)?.stack))
        .finally(() => {
          this.running.delete(jobId);
          this.pump();
        });
    }
  }
}
