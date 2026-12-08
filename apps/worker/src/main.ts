/**
 * MediaFlow background worker (BullMQ consumer).
 *
 * Used when the API runs with QUEUE_DRIVER=bullmq. It must share with the API:
 *  - DATABASE_URL  (job state, progress, cancellation flag)
 *  - REDIS_URL     (queue)
 *  - TEMP_DIR      (finished files are served by the API — same host or shared volume)
 *
 * On free tiers you normally don't need this: the API's inline queue runs the
 * same JobRunner in-process. See DEPLOYMENT.md.
 */
import os from 'node:os';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { Worker } from 'bullmq';
import { createRepository } from '@mediaflow/database';
import { createDefaultRegistry, SafeHttpClient } from '@mediaflow/platform-adapters';
import { JobRunner } from '@mediaflow/processing';

const QUEUE_NAME = 'mediaflow-jobs'; // must match apps/api/src/downloads/queue/queue.ts

const env = process.env;
const int = (v: string | undefined, d: number) => (Number(v) > 0 ? Math.floor(Number(v)) : d);

async function main() {
  if (!env.REDIS_URL || !env.DATABASE_URL) {
    console.error('[worker] REDIS_URL and DATABASE_URL are required');
    process.exit(1);
  }
  const tempDir = path.resolve(env.TEMP_DIR || path.join(os.tmpdir(), 'mediaflow'));
  await mkdir(tempDir, { recursive: true });

  const repo = createRepository(env.DATABASE_URL);
  const registry = createDefaultRegistry({ enableDirectMedia: ['1', 'true', 'yes'].includes((env.ENABLE_DIRECT_MEDIA ?? '').toLowerCase()) });
  const http = new SafeHttpClient({ userAgent: env.HTTP_USER_AGENT || 'MediaFlow/0.1 (self-hosted media tool)' });
  const runner = new JobRunner(repo, registry, http, {
    tempDir,
    maxSourceBytes: int(env.MAX_SOURCE_MB, 500) * 1024 * 1024,
    readyTtlMs: int(env.READY_TTL_MINUTES, 30) * 60_000,
    ffmpegThreads: int(env.FFMPEG_THREADS, 2),
    ffmpegTimeoutMs: int(env.FFMPEG_TIMEOUT_MINUTES, 30) * 60_000,
  });

  const worker = new Worker<{ jobId: string }>(
    QUEUE_NAME,
    async (job) => {
      const { jobId } = job.data;
      const ac = new AbortController();
      // Cancellation is requested by the API via a DB flag; poll it while running.
      const poll = setInterval(async () => {
        const rec = await repo.getJob(jobId).catch(() => null);
        if (!rec || rec.cancelRequested) ac.abort();
      }, 1000);
      try {
        const result = await runner.run(jobId, ac.signal);
        console.log(`[worker] job ${jobId} → ${result?.status}`);
      } finally {
        clearInterval(poll);
      }
    },
    { connection: { url: env.REDIS_URL, maxRetriesPerRequest: null }, concurrency: int(env.MAX_CONCURRENT_JOBS, 2) },
  );

  worker.on('failed', (job, err) => console.error(`[worker] job ${job?.id} crashed: ${err.message}`));
  console.log(`[worker] listening on "${QUEUE_NAME}" · temp=${tempDir}`);

  const shutdown = async () => {
    console.log('[worker] shutting down');
    await worker.close();
    await repo.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
