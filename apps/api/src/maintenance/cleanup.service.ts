import { Inject, Injectable, Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { mkdir } from 'node:fs/promises';
import type { Repository } from '@mediaflow/database';
import { removeJobDir, sweepTempDir } from '@mediaflow/processing';
import { ACTIVE_JOB_STATUSES } from '@mediaflow/shared';
import type { AppConfig } from '../config';
import { CONFIG, REPOSITORY } from '../core/tokens';

/**
 * Periodic cleanup (every 2 minutes):
 *  - expired jobs → temp files deleted, record removed
 *  - orphaned temp folders (crash leftovers) → deleted
 *  - expired analyses and history beyond retention → deleted
 */
@Injectable()
export class CleanupService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger('Cleanup');
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(CONFIG) private readonly cfg: AppConfig,
    @Inject(REPOSITORY) private readonly repo: Repository,
  ) {}

  async onModuleInit() {
    await mkdir(this.cfg.tempDir, { recursive: true });
    this.timer = setInterval(() => void this.sweep(), 120_000);
    this.timer.unref();
    void this.sweep();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async sweep() {
    if (this.running) return;
    this.running = true;
    try {
      const now = new Date();
      const expired = await this.repo.listExpiredJobs(now);
      for (const j of expired) {
        await removeJobDir(this.cfg.tempDir, j.id).catch(() => undefined);
        if (j.outputPath) {
          // Phase 1: file deleted; keep the record a day so the UI can show "Expired".
          await this.repo.updateJob(j.id, {
            outputPath: undefined,
            status: j.status === 'ready' ? 'expired' : j.status,
            expiresAt: new Date(now.getTime() + 86_400_000),
          });
        } else {
          // Phase 2: record removed (history keeps delivered downloads).
          await this.repo.deleteJob(j.id);
        }
      }
      const activeIds = new Set((await this.repo.listJobsWithStatus([...ACTIVE_JOB_STATUSES, 'ready', 'delivered'], 1000)).map((j) => j.id));
      const orphans = await sweepTempDir(this.cfg.tempDir, this.cfg.readyTtlMs + 10 * 60_000, (id) => activeIds.has(id));
      const media = await this.repo.deleteExpiredMedia(now);
      const history = await this.repo.deleteHistoryBefore(new Date(now.getTime() - this.cfg.historyRetentionDays * 86_400_000));
      if (expired.length || orphans || media || history) {
        this.logger.log(`Removed ${expired.length} expired jobs, ${orphans} orphan folders, ${media} analyses, ${history} history rows`);
      }
    } catch (e) {
      this.logger.error(`Cleanup failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }
}
