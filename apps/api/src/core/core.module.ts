import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { createRepository, type Repository } from '@mediaflow/database';
import { createDefaultRegistry, SafeHttpClient } from '@mediaflow/platform-adapters';
import { JobRunner } from '@mediaflow/processing';
import { loadConfig, type AppConfig } from '../config';
import { CONFIG, HTTP_CLIENT, JOB_QUEUE, JOB_RUNNER, REGISTRY, REPOSITORY } from './tokens';
import { createQueue } from '../downloads/queue/queue.factory';

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    {
      provide: REPOSITORY,
      inject: [CONFIG],
      useFactory: (cfg: AppConfig) => {
        const repo = createRepository(cfg.databaseUrl);
        new Logger('Database').log(repo.kind === 'memory' ? 'DATABASE_URL not set — using in-memory storage (local dev mode)' : 'Using PostgreSQL');
        return repo;
      },
    },
    { provide: REGISTRY, inject: [CONFIG], useFactory: (cfg: AppConfig) => createDefaultRegistry({ enableDirectMedia: cfg.enableDirectMedia }) },
    { provide: HTTP_CLIENT, inject: [CONFIG], useFactory: (cfg: AppConfig) => new SafeHttpClient({ userAgent: cfg.userAgent }) },
    {
      provide: JOB_RUNNER,
      inject: [REPOSITORY, REGISTRY, HTTP_CLIENT, CONFIG],
      useFactory: (repo, registry, http, cfg: AppConfig) => {
        const logger = new Logger('JobRunner');
        return new JobRunner(
          repo,
          registry,
          http,
          {
            tempDir: cfg.tempDir,
            maxSourceBytes: cfg.limits.maxSourceBytes,
            readyTtlMs: cfg.readyTtlMs,
            ffmpegThreads: cfg.ffmpegThreads,
            ffmpegTimeoutMs: cfg.ffmpegTimeoutMs,
          },
          { log: (m) => logger.log(m), warn: (m) => logger.warn(m), error: (m, e) => logger.error(m, (e as Error)?.stack) },
        );
      },
    },
    { provide: JOB_QUEUE, inject: [CONFIG, REPOSITORY, JOB_RUNNER], useFactory: createQueue },
  ],
  exports: [CONFIG, REPOSITORY, REGISTRY, HTTP_CLIENT, JOB_RUNNER, JOB_QUEUE],
})
export class CoreModule implements OnApplicationShutdown {
  constructor(@Inject(REPOSITORY) private readonly repo: Repository) {}

  async onApplicationShutdown() {
    await this.repo.close();
  }
}
