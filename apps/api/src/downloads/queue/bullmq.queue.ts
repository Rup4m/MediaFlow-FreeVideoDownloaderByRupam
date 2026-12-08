import type { Repository } from '@mediaflow/database';
import type { Queue } from 'bullmq';
import { BULLMQ_QUEUE_NAME, type JobQueue } from './queue';

/**
 * Producer side of the BullMQ queue. The consumer is apps/worker. Both share
 * PostgreSQL (job state) and TEMP_DIR (output files) — see DEPLOYMENT.md.
 */
export class BullMqQueue implements JobQueue {
  readonly mode = 'bullmq' as const;
  private readonly queue: Queue;

  constructor(
    redisUrl: string,
    private readonly repo: Repository,
  ) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Queue } = require('bullmq') as typeof import('bullmq');
    this.queue = new Queue(BULLMQ_QUEUE_NAME, {
      connection: { url: redisUrl, maxRetriesPerRequest: null },
      defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 1000, attempts: 1 },
    });
  }

  async enqueue(jobId: string) {
    await this.queue.add('process', { jobId }, { jobId });
  }

  async cancel(jobId: string) {
    const job = await this.queue.getJob(jobId);
    const state = await job?.getState();
    if (job && (state === 'waiting' || state === 'delayed' || state === 'prioritized')) {
      await job.remove();
      await this.repo.updateJob(jobId, { status: 'cancelled', progress: null, completedAt: new Date() });
      return;
    }
    // Running: the worker polls this flag and aborts FFmpeg / the transfer.
    await this.repo.updateJob(jobId, { cancelRequested: true });
  }

  async stats() {
    const c = await this.queue.getJobCounts('active', 'waiting');
    return { running: c.active ?? 0, waiting: c.waiting ?? 0 };
  }

  async close() {
    await this.queue.close();
  }
}
