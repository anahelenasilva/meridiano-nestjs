import { DatabaseService, queryAll, queryOne } from '@libs/database';
import { Injectable } from '@nestjs/common';

interface BookmarkedArticleIdRow {
  article_id: string;
}

@Injectable()
export class BookmarksReadService {
  constructor(private readonly databaseService: DatabaseService) {}

  async isBookmarked(userId: string, articleId: string): Promise<boolean> {
    const db = this.databaseService.getDbConnection();
    const row = await queryOne(
      db,
      `SELECT 1 FROM bookmarks WHERE user_id = ? AND article_id = ? LIMIT 1`,
      [userId, articleId],
    );
    return !!row;
  }

  async getBookmarkedArticleIds(
    userId: string,
    articleIds: readonly string[],
  ): Promise<Set<string>> {
    if (articleIds.length === 0) {
      return new Set();
    }

    const uniqueArticleIds = [...new Set(articleIds)];
    const db = this.databaseService.getDbConnection();

    const rows = await queryAll<BookmarkedArticleIdRow>(
      db,
      `
        SELECT article_id
        FROM bookmarks
        WHERE user_id = ? AND article_id = ANY(?::uuid[])
      `,
      [userId, uniqueArticleIds],
    );

    return new Set(rows.map((row) => row.article_id));
  }
}
