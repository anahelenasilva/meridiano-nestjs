import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsBoolean,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateYoutubeTranscriptionDto {
  @ArrayNotEmpty()
  @ArrayMaxSize(25, { message: 'A batch may contain at most 25 URLs' })
  @IsString({ each: true })
  urls: string[];

  @ApiPropertyOptional({
    deprecated: true,
    description:
      'Ignored. Each video is filed under the YouTube Channel that uploaded it.',
  })
  @IsOptional()
  @IsString()
  channelId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500, {
    message: 'customPrompt must not exceed 500 characters',
  })
  customPrompt?: string;

  @IsOptional()
  @IsBoolean()
  generateAudio?: boolean;
}
