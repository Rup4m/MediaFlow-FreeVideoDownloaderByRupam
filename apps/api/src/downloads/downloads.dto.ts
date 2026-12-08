import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import type { FileNameStyle } from '@mediaflow/shared';

export class CreateDownloadDto {
  @ApiProperty({ description: 'mediaId returned by POST /api/media/analyze' })
  @IsUUID()
  mediaId!: string;

  @ApiProperty({ description: 'Format id from the analysis', example: 'mp3-192' })
  @IsString()
  @MaxLength(80)
  @Matches(/^[a-z0-9-]+$/)
  formatId!: string;

  @ApiPropertyOptional({ enum: ['title', 'title-quality', 'platform-title-quality'] })
  @IsOptional()
  @IsIn(['title', 'title-quality', 'platform-title-quality'])
  fileNameStyle?: FileNameStyle;
}
