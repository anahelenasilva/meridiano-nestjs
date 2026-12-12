import { NoteResponseDto } from '../../notes/note.entity';
import { ArticleCategory } from '../article.entity';

export class ArticleListItemDto {
  id: string;
  url: string;
  title: string;
  published_date: Date;
  feed_source: string;
  feed_profile: string;
  raw_content: string;
  processed_content?: string | null;
  content_html: string | null;
  processed_content_html: string | null;
  impact_rating?: number | null;
  image_url?: string | null;
  categories?: ArticleCategory[] | null;
  custom_prompt?: string | null;
  created_at: Date;
  archived_at?: Date | null;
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
