import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { existsSync } from 'node:fs';
import type { Repository } from '@mediaflow/database';
import { ffmpegPath, ffprobePath } from '@mediaflow/processing';
import type { AppConfig } from '../config';
import { CONFIG, JOB_QUEUE, REPOSITORY } from '../core/tokens';
import type { JobQueue } from '../downloads/queue/queue';

@ApiTags('health')
@Controller('health')
export class HealthController {
  private readonly startedAt = Date.now();

  constructor(
    @Inject(REPOSITORY) private readonly repo: Repository,
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  @Get()
  @SkipThrottle()
  @ApiOperation({ summary: 'Liveness + dependency status (used by Render health checks and the web app wake-up ping)' })
  async health() {
    const dbOk = await this.repo.ping();
    const ffmpegOk = safeExists(ffmpegPath) && safeExists(ffprobePath);
    return {
      status: dbOk && ffmpegOk ? 'ok' : 'degraded',
      uptimeSeconds: Math.round((Date.now() - this.startedAt) / 1000),
      database: { kind: this.repo.kind, ok: dbOk },
      queue: { mode: this.queue.mode, ...(await this.queue.stats().catch(() => ({ running: -1, waiting: -1 }))) },
      ffmpeg: ffmpegOk,
      limits: {
        maxSourceMB: Math.round(this.cfg.limits.maxSourceBytes / 1024 / 1024),
        maxTranscodeHeight: this.cfg.limits.maxTranscodeHeight,
        maxTranscodeMinutes: Math.round(this.cfg.limits.maxTranscodeSeconds / 60),
      },
    };
  }
}

function safeExists(fn: () => string): boolean {
  try {
    return existsSync(fn());
  } catch {
    return false;
  }
}
