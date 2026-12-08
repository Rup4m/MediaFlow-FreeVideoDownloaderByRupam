import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AdapterRegistry } from '@mediaflow/platform-adapters';
import type { PlatformInfo } from '@mediaflow/shared';
import type { AppConfig } from '../config';
import { CONFIG, REGISTRY } from '../core/tokens';

@ApiTags('platforms')
@Controller('platforms')
export class PlatformsController {
  constructor(
    @Inject(REGISTRY) private readonly registry: AdapterRegistry,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Platforms, their real capabilities on this server, and limitations' })
  list(): PlatformInfo[] {
    return this.registry.platformInfo(this.cfg.auth).filter((p) => p.id !== 'direct' || this.cfg.enableDirectMedia);
  }
}
