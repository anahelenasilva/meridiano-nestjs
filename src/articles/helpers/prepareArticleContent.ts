import { Logger } from '@nestjs/common';
import { marked } from 'marked';

import { DBArticle } from '../article.entity';

const logger = new Logger('prepareArticleContent');

export type WithContentHtml<T> = T & {
  processed_content_html: string | null;
  content_html: string | null;
};

async function renderMarkdown(
  article: DBArticle,
  field: 'processed_content' | 'raw_content',
): Promise<string | null> {
  const content = article[field];
  if (!content) {
    return null;
  }
  try {
    return await marked.parse(content);
  } catch (error) {
    logger.warn(
      `Error rendering ${field} of article ${article.title} (${article.id}): ${(error as Error).message}`,
    );
    return null;
  }
}

export async function prepareArticleContent<T extends DBArticle>(
  article: T,
): Promise<WithContentHtml<T>> {
  return {
    ...article,
    processed_content_html: await renderMarkdown(article, 'processed_content'),
    content_html: await renderMarkdown(article, 'raw_content'),
  };
}
