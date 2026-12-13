import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { FeedProfile } from '../../../shared/types/feed';

const CUSTOM_PROMPT_MAX_LENGTH = 500;

export class GenerateCustomBriefInputDto {
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(10)
  @IsUUID('all', { each: true })
  articleIds: string[];

  @IsEnum(FeedProfile, { message: 'Invalid feed profile' })
  feedProfile: FeedProfile;

  @IsOptional()
  @IsString()
  @MaxLength(CUSTOM_PROMPT_MAX_LENGTH, {
    message: `customPrompt must not exceed ${CUSTOM_PROMPT_MAX_LENGTH} characters`,
  })
  customPrompt?: string;
}
