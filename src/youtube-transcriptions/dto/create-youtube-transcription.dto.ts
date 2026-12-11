import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateYoutubeTranscriptionDto {
  @ArrayNotEmpty()
  @ArrayMaxSize(25, { message: 'A batch may contain at most 25 URLs' })
  @IsString({ each: true })
  urls: string[];

  @IsNotEmpty()
  @IsString()
  channelId: string;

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
