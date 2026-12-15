import { FeedProfile } from '../shared/types/feed';
import { ArticleCategory } from './article.entity';
import { ArticlesService } from './articles.service';
import {
  answerDb,
  buildArticlesService,
  createArticlesServiceMocks,
  dbCall,
  makeArticleRow,
  resetArticlesServiceMocks,
} from './test-helpers';

describe('ArticlesService processing pipeline', () => {
  const mocks = createArticlesServiceMocks();
  const { mockDb } = mocks;
  let service: ArticlesService;

  beforeEach(() => {
    service = buildArticlesService(mocks);
  });

  afterEach(resetArticlesServiceMocks);

  describe.each([
    ['getUnprocessedArticles', 'processed_content IS NULL'],
    [
      'getUnratedArticles',
      'processed_content IS NOT NULL AND impact_rating IS NULL',
    ],
    [
      'getUncategorizedArticles',
      'processed_content IS NOT NULL AND categories IS NULL',
    ],
  ] as const)('%s', (method, pending) => {
    it('selects the pending rows of one profile, newest first, up to the limit', async () => {
      answerDb(mockDb.all, [makeArticleRow()]);

      const articles = await service[method](FeedProfile.TECHNOLOGY, 50);

      expect(dbCall(mockDb.all)).toStrictEqual({
        sql: `SELECT * FROM articles WHERE feed_profile = ? AND ${pending} ORDER BY published_date DESC LIMIT ?`,
        params: ['technology', 50],
      });
      expect(articles.map((a) => a.id)).toStrictEqual(['a-1']);
    });
  });

  describe('getUnprocessedArticleById', () => {
    it('selects the article only while it has no processed content', async () => {
      answerDb(mockDb.get, makeArticleRow());

      const article = await service.getUnprocessedArticleById('a-1');

      expect(dbCall(mockDb.get)).toStrictEqual({
        sql: 'SELECT * FROM articles WHERE id = ? AND processed_content IS NULL',
        params: ['a-1'],
      });
      expect(article?.published_date).toStrictEqual(
        new Date('2026-05-15T10:00:00.000Z'),
      );
    });

    it('resolves null when the article is processed or missing', async () => {
      answerDb(mockDb.get, undefined);

      await expect(service.getUnprocessedArticleById('a-1')).resolves.toBe(
        null,
      );
    });
  });

  describe('updateArticleProcessing', () => {
    const sql =
      'UPDATE articles SET processed_content = ?, embedding = ? WHERE id = ?';

    it('stores the summary and the embedding as JSON', async () => {
      answerDb(mockDb.run);

      await service.updateArticleProcessing('a-1', 'summary', [0.1, 0.2]);

      expect(dbCall(mockDb.run)).toStrictEqual({
        sql,
        params: ['summary', '[0.1,0.2]', 'a-1'],
      });
    });

    it('stores a null embedding when none is given', async () => {
      answerDb(mockDb.run);

      await service.updateArticleProcessing('a-1', 'summary');

      expect(dbCall(mockDb.run).params).toStrictEqual(['summary', null, 'a-1']);
    });
  });

  it('updateArticleRating stores the impact rating', async () => {
    answerDb(mockDb.run);

    await service.updateArticleRating('a-1', 4);

    expect(dbCall(mockDb.run)).toStrictEqual({
      sql: 'UPDATE articles SET impact_rating = ? WHERE id = ?',
      params: [4, 'a-1'],
    });
  });

  it('updateArticleCategories stores the categories as JSON', async () => {
    answerDb(mockDb.run);

    await service.updateArticleCategories('a-1', [
      ArticleCategory.NEWS,
      ArticleCategory.BLOG,
    ]);

    expect(dbCall(mockDb.run)).toStrictEqual({
      sql: 'UPDATE articles SET categories = ? WHERE id = ?',
      params: [
        JSON.stringify([ArticleCategory.NEWS, ArticleCategory.BLOG]),
        'a-1',
      ],
    });
  });
});
