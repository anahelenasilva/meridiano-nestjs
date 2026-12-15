import { ArticlesService } from './articles.service';
import {
  answerDb,
  buildArticlesService,
  createArticlesServiceMocks,
  dbCall,
  makeArticleRow,
  resetArticlesServiceMocks,
} from './test-helpers';

describe('ArticlesService listArticles', () => {
  const mocks = createArticlesServiceMocks();
  const { mockDb } = mocks;
  let service: ArticlesService;

  beforeEach(() => {
    service = buildArticlesService(mocks);
    answerDb(mockDb.all, [{ ...makeArticleRow(), has_audio: true }]);
    answerDb(mockDb.get, { count: 7 });
  });

  afterEach(resetArticlesServiceMocks);

  const orderAndPage = () => {
    const { sql, params } = dbCall(mockDb.all);
    return { order: sql.slice(sql.indexOf('ORDER BY')), params };
  };

  it('pages 20 rows at a time, newest first, by default', async () => {
    await service.listArticles({});

    expect(orderAndPage()).toStrictEqual({
      order: 'ORDER BY published_date DESC LIMIT ? OFFSET ?',
      params: [20, 0],
    });
  });

  it('skips the rows of the earlier pages', async () => {
    await service.listArticles({}, { page: 3, perPage: 10 });

    expect(orderAndPage().params).toStrictEqual([10, 20]);
  });

  it.each(['published_date', 'title', 'impact_rating', 'created_at'])(
    'sorts ascending by %s when asked',
    async (sortBy) => {
      await service.listArticles({}, { sortBy, direction: 'asc' });

      expect(orderAndPage().order).toBe(
        `ORDER BY ${sortBy} ASC LIMIT ? OFFSET ?`,
      );
    },
  );

  it.each(['raw_content', ''])(
    'sorts by published_date, descending, for the unknown column %p and an unknown direction',
    async (sortBy) => {
      await service.listArticles({}, { sortBy, direction: 'ascending' });

      expect(orderAndPage().order).toBe(
        'ORDER BY published_date DESC LIMIT ? OFFSET ?',
      );
    },
  );

  it('applies the filter to both the page and the count', async () => {
    await service.listArticles(
      { feedProfile: 'technology', archiveScope: 'all' },
      { page: 2, perPage: 5 },
    );

    const list = dbCall(mockDb.all);
    expect(list.sql).toMatch(
      /^SELECT id, .*, EXISTS \( SELECT 1 FROM audio_files af WHERE af\.source_type = 'article' AND af\.source_id = articles\.id \) AS has_audio FROM articles WHERE feed_profile = \? ORDER BY/,
    );
    expect(list.params).toStrictEqual(['technology', 5, 5]);
    expect(dbCall(mockDb.get)).toStrictEqual({
      sql: 'SELECT COUNT(*) as count FROM articles WHERE feed_profile = ?',
      params: ['technology'],
    });
  });

  it('returns the mapped rows with their audio flag and the total', async () => {
    const { articles, total } = await service.listArticles({});

    expect(total).toBe(7);
    expect(articles).toStrictEqual([
      expect.objectContaining({
        id: 'a-1',
        has_audio: true,
        published_date: new Date('2026-05-15T10:00:00.000Z'),
      }),
    ]);
  });
});

describe('ArticlesService lookups', () => {
  const mocks = createArticlesServiceMocks();
  const { mockDb } = mocks;
  let service: ArticlesService;

  beforeEach(() => {
    service = buildArticlesService(mocks);
  });

  afterEach(resetArticlesServiceMocks);

  it('getArticleById selects the article columns by id', async () => {
    answerDb(mockDb.get, makeArticleRow());

    await service.getArticleById('a-1');

    const { sql, params } = dbCall(mockDb.get);
    expect(sql).toMatch(/^SELECT id, url, .* FROM articles WHERE id = \?$/);
    expect(params).toStrictEqual(['a-1']);
  });

  it('getArticleByUrl selects the article columns by url', async () => {
    answerDb(mockDb.get, makeArticleRow());

    await service.getArticleByUrl('https://example.com/1');

    const { sql, params } = dbCall(mockDb.get);
    expect(sql).toMatch(/^SELECT id, url, .* FROM articles WHERE url = \?$/);
    expect(params).toStrictEqual(['https://example.com/1']);
  });

  describe('articleExists', () => {
    it('looks the url up', async () => {
      answerDb(mockDb.get, { id: 'a-1' });

      await service.articleExists('https://example.com/1');

      expect(dbCall(mockDb.get)).toStrictEqual({
        sql: 'SELECT id FROM articles WHERE url = ?',
        params: ['https://example.com/1'],
      });
    });

    it('is false when no row has the url', async () => {
      answerDb(mockDb.get, undefined);

      await expect(
        service.articleExists('https://example.com/2'),
      ).resolves.toBe(false);
    });
  });

  it('getDistinctFeedProfiles lists each profile once, in name order', async () => {
    answerDb(mockDb.all, [
      { feed_profile: 'brasil' },
      { feed_profile: 'technology' },
    ]);

    const profiles = await service.getDistinctFeedProfiles();

    expect(profiles).toStrictEqual(['brasil', 'technology']);
    expect(dbCall(mockDb.all)).toStrictEqual({
      sql: 'SELECT DISTINCT feed_profile FROM articles ORDER BY feed_profile',
      params: [],
    });
  });

  describe('getRelatedArticles', () => {
    it('finds active articles of the same profile closest in time, excluding the article', async () => {
      answerDb(mockDb.get, {
        feed_profile: 'technology',
        published_date: '2026-05-15T10:00:00.000Z',
      });
      answerDb(mockDb.all, [makeArticleRow({ id: 'a-2' })]);

      const related = await service.getRelatedArticles('a-1', 3);

      expect(dbCall(mockDb.get)).toStrictEqual({
        sql: 'SELECT feed_profile, published_date FROM articles WHERE id = ?',
        params: ['a-1'],
      });
      const { sql, params } = dbCall(mockDb.all);
      expect(sql).toMatch(
        /FROM articles WHERE archived_at IS NULL AND feed_profile = \? AND id != \? ORDER BY ABS\(EXTRACT\(epoch FROM \(published_date - \?::timestamp\)\)\) ASC LIMIT \?$/,
      );
      expect(params).toStrictEqual([
        'technology',
        'a-1',
        '2026-05-15T10:00:00.000Z',
        3,
      ]);
      expect(related.map((a) => a.id)).toStrictEqual(['a-2']);
    });

    it('returns no articles when the article does not exist', async () => {
      answerDb(mockDb.get, undefined);

      await expect(
        service.getRelatedArticles('missing'),
      ).resolves.toStrictEqual([]);
      expect(mockDb.all).not.toHaveBeenCalled();
    });
  });
});
