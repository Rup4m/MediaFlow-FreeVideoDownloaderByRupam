import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllErrorsFilter } from './common/errors.filter';
import { CoreModule } from './core/core.module';
import { DownloadsController } from './downloads/downloads.controller';
import { DownloadsService } from './downloads/downloads.service';
import { HealthController } from './health/health.controller';
import { CleanupService } from './maintenance/cleanup.service';
import { MediaController } from './media/media.controller';
import { MediaService } from './media/media.service';
import { PlatformsController } from './platforms/platforms.controller';

@Module({
  imports: [
    CoreModule,
    // Global per-IP rate limit; tighter limits on analyze/download routes.
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 120 }]),
  ],
  controllers: [MediaController, DownloadsController, PlatformsController, HealthController],
  providers: [
    MediaService,
    DownloadsService,
    CleanupService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: AllErrorsFilter },
  ],
})
export class AppModule {}
