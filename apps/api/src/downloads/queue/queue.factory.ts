import type { Repository } from '@mediaflow/database';
import type { JobRunner } from '@mediaflow/processing';
import type { AppConfig } from '../../config';
import { BullMqQueue } from './bullmq.queue';
import { InlineQueue } from './inline.queue';
import type { JobQueue } from './queue';

export async function createQueue(cfg: AppConfig, repo: Repository, runner: JobRunner): Promise<JobQueue> {
  if (cfg.queueDriver === 'bullmq') return new BullMqQueue(cfg.redisUrl!, repo);
  const q = new InlineQueue(repo, runner, cfg.maxConcurrentJobs);
  await q.recoverOrphans();
  return q;
}
