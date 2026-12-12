import { ArticleCategory, DBArticle } from './article.entity';

export interface ArticleRow {
  id: string;
  url: string;
  title: string;
  published_date: string;
  feed_source: string;
  raw_content: string;
  processed_content?: string | null;
  embedding?: string | null;
  impact_rating?: number | null;
  feed_profile: string;
  image_url?: string | null;
  categories?: string | null;
  custom_prompt?: string | null;
  created_at: string;
  archived_at?: string | null;
}

type ArticleColumn = Exclude<keyof ArticleRow, 'embedding'>;

const ARTICLE_COLUMNS: Record<ArticleColumn, true> = {
  id: true,
  url: true,
  title: true,
  published_date: true,
  feed_source: true,
  feed_profile: true,
  raw_content: true,
  processed_content: true,
  impact_rating: true,
  image_url: true,
  categories: true,
  custom_prompt: true,
  created_at: true,
  archived_at: true,
};

const ARTICLE_COLUMN_NAMES = Object.keys(ARTICLE_COLUMNS) as ArticleColumn[];

export function articleColumns(alias?: string): string {
  const prefix = alias ? `${alias}.` : '';
  return ARTICLE_COLUMN_NAMES.map((column) => `${prefix}${column}`).join(', ');
}

function parseCategories(
  categories: string,
  row: ArticleRow,
): ArticleCategory[] {
  try {
    return JSON.parse(categories) as ArticleCategory[];
  } catch (error) {
    throw new Error(
      `Error parsing categories of article ${row.title} (${row.id}): ${(error as Error).message}`,
    );
  }
}

export function mapArticleRow(row: ArticleRow): DBArticle {
  return {
    ...row,
    published_date: new Date(row.published_date),
    created_at: new Date(row.created_at),
    categories: row.categories
      ? parseCategories(row.categories, row)
      : undefined,
    archived_at: row.archived_at ? new Date(row.archived_at) : null,
  };
}
