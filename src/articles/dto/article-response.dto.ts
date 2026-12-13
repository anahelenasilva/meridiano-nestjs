import { ArticleCategory, DBArticle } from '../article.entity';

export class ArticleResponseDto implements Omit<DBArticle, 'embedding'> {
  id: string;
  url: string;
  title: string;
  published_date: Date;
  feed_source: string;
  feed_profile: string;
  raw_content: string;
  processed_content?: string | null;
  impact_rating?: number | null;
  image_url?: string | null;
  categories?: ArticleCategory[] | null;
  custom_prompt?: string | null;
  created_at: Date;
  archived_at?: Date | null;
}
