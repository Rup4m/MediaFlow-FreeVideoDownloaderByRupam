/**
 * Queue abstraction so the API does not care where jobs run.
 *  - inline: jobs run inside the API process (local dev, single free-tier instance)
 *  - bullmq: jobs are pushed to Redis and executed by apps/worker
 */
export interface JobQueue {
  readonly mode: 'inline' | 'bullmq';
  enqueue(jobId: string): Promise<void>;
  /** Request cancellation (queued or running). */
  cancel(jobId: string): Promise<void>;
  stats(): Promise<{ running: number; waiting: number }>;
  close(): Promise<void>;
}

export const BULLMQ_QUEUE_NAME = 'mediaflow-jobs';
