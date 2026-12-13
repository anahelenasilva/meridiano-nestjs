import { NoteResponseDto } from '../../notes/note.entity';
import { ArticleResponseDto } from './article-response.dto';

export class ArticleListItemDto extends ArticleResponseDto {
  content_html: string | null;
  processed_content_html: string | null;
  has_audio: boolean;
  note: NoteResponseDto | null;
  is_bookmarked: boolean;
}

export class ArticlesPaginationDto {
  page: number;
  per_page: number;
  total_pages: number;
  total_articles: number;
}

export class ArticlesFiltersDto {
  sort_by: string;
  direction: string;
  feed_profile: string;
  feed_source: string;
  search_term: string;
  start_date: string;
  end_date: string;
  preset: string;
  category: string;
}

export class ListArticlesResponseDto {
  articles: ArticleListItemDto[];
  pagination: ArticlesPaginationDto;
  filters: ArticlesFiltersDto;
  available_profiles: string[];
  available_categories: string[];
  available_sources: string[];
}
