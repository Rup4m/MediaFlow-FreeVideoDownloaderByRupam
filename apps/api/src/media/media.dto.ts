import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class AnalyzeDto {
  @ApiProperty({ example: 'https://archive.org/details/Popeye_forPresident', description: 'Media page URL' })
  @IsString()
  @MinLength(4)
  @MaxLength(2048)
  url!: string;

  @ApiPropertyOptional({ description: 'Bypass the cached analysis for this URL' })
  @IsOptional()
  @IsBoolean()
  refresh?: boolean;
}

export class DetectDto {
  @ApiProperty({ example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
  @IsString()
  @MinLength(4)
  @MaxLength(2048)
  url!: string;
}
