import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsDate,
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxDate,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { FeedProfile } from '../../shared/types/feed';
import { ArticleCategory } from '../article.entity';

const TITLE_MAX_LENGTH = 500;
const FEED_SOURCE_MAX_LENGTH = 255;

// class-validator's @IsOptional skips null too, which would blank a NOT NULL
// column, so @ValidateIf(value !== undefined) skips only an omitted key:
// https://github.com/typestack/class-validator#conditional-validation
export class UpdateArticleDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsNotEmpty()
  @MaxLength(TITLE_MAX_LENGTH)
  title?: string;

  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Date)
  @IsDate({ message: 'publishedDate must be a valid date' })
  @MaxDate(() => new Date(), {
    message: 'publishedDate cannot be in the future',
  })
  publishedDate?: Date;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsNotEmpty()
  @MaxLength(FEED_SOURCE_MAX_LENGTH)
  feedSource?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(FeedProfile, { message: 'Invalid feed profile' })
  feedProfile?: FeedProfile;

  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @IsEnum(ArticleCategory, {
    each: true,
    message: 'Invalid category',
  })
  categories?: ArticleCategory[];
}
