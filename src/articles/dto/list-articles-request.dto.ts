import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import type { ArticlePage } from '../articles.service';
import type { ArticleFilter } from '../helpers/article-filter';

export const MAX_PER_PAGE = 100;

// Postgres reads OFFSET as a bigint, so (page - 1) * perPage stays within it:
// https://www.postgresql.org/docs/current/datatype-numeric.html#DATATYPE-INT
export const MAX_PAGE = 1_000_000;

export class ListArticlesRequestDto
  implements Omit<ArticleFilter, 'archiveScope'>, Partial<ArticlePage>
{
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PER_PAGE)
  perPage?: number;

  @IsOptional()
  @IsString()
  sortBy?: string;

  @IsOptional()
  @IsString()
  direction?: string;

  @IsOptional()
  @IsString()
  feedProfile?: string;

  @IsOptional()
  @IsString()
  feedSource?: string;

  @IsOptional()
  @IsString()
  searchTerm?: string;

  @IsOptional()
  @IsString()
  startDate?: string;

  @IsOptional()
  @IsString()
  endDate?: string;

  @IsOptional()
  @IsString()
  preset?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  archive_scope?: string;
}
