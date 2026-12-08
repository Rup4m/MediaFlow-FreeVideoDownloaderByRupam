import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { DetectResult, MediaAnalysis } from '@mediaflow/shared';
import { AnalyzeDto, DetectDto } from './media.dto';
import { MediaService } from './media.service';

@ApiTags('media')
@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Post('detect')
  @HttpCode(200)
  @ApiOperation({ summary: 'Identify the platform of a URL and what it permits (no network calls)' })
  detect(@Body() dto: DetectDto): DetectResult {
    return this.media.detect(dto.url);
  }

  @Post('analyze')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({ summary: 'Fetch real metadata and available formats from the platform' })
  @ApiOkResponse({ description: 'MediaAnalysis' })
  analyze(@Body() dto: AnalyzeDto): Promise<MediaAnalysis> {
    return this.media.analyze(dto.url, { refresh: dto.refresh });
  }

  @Get(':mediaId')
  @ApiOperation({ summary: 'Get a stored analysis (metadata + formats)' })
  get(@Param('mediaId', new ParseUUIDPipe()) id: string): Promise<MediaAnalysis> {
    return this.media.get(id);
  }

  @Get(':mediaId/formats')
  @ApiOperation({ summary: 'List formats of a stored analysis' })
  async formats(@Param('mediaId', new ParseUUIDPipe()) id: string) {
    const a = await this.media.get(id);
    return { mediaId: a.mediaId, formats: a.formats, expiresAt: a.expiresAt };
  }
}
