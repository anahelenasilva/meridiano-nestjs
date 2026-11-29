import { mock } from 'jest-mock-extended';
import { BookmarksReadService } from '../../bookmarks/bookmarks-read.service';
import { Note } from '../../notes/note.entity';
import { NotesReadService } from '../../notes/notes-read.service';
import { ProfilesService } from '../../profiles/profiles.service';
import { FeedProfile } from '../../shared/types/feed';
import { ArticleListRow, ArticlesService } from '../articles.service';
import { ListArticlesQuery } from './list-articles.query';

describe('ListArticlesQuery', () => {
  const mockService = mock<ArticlesService>();
  const mockProfilesService = mock<ProfilesService>();
  const mockNotesReadService = mock<NotesReadService>();
  const mockBookmarksReadService = mock<BookmarksReadService>();

  const userId = 'user-1';
  const articleA: ArticleListRow = {
    id: '11111111-1111-1111-1111-111111111111',
    url: 'https://example.com/a',
    title: 'Article A',
    published_date: new Date('2024-01-01T00:00:00.000Z'),
    feed_source: 'Source A',
    raw_content: 'Raw A',
    processed_content: 'Processed A',
    embedding: null,
    impact_rating: 3,
    feed_profile: FeedProfile.TECHNOLOGY,
    image_url: null,
    created_at: new Date('2024-01-01T00:00:00.000Z'),
    categories: null,
    has_audio: true,
  };
  const articleB: ArticleListRow = {
    ...articleA,
    id: '22222222-2222-2222-2222-222222222222',
    url: 'https://example.com/b',
    title: 'Article B',
    raw_content: 'Raw B',
    processed_content: 'Processed B',
    has_audio: false,
  };

  let query: ListArticlesQuery;

  beforeEach(() => {
    jest.clearAllMocks();
    mockProfilesService.getAvailableProfiles.mockReturnValue([
      FeedProfile.TECHNOLOGY,
    ]);
    mockService.getDistinctCategories.mockResolvedValue(['news']);
    mockService.getDistinctFeedSources.mockResolvedValue(['Will Larson']);
    mockNotesReadService.getActiveNotesBySourceIds.mockResolvedValue(new Map());
    mockBookmarksReadService.getBookmarkedArticleIds.mockResolvedValue(
      new Set(),
    );

    query = new ListArticlesQuery(
      mockService,
      mockProfilesService,
      mockNotesReadService,
      mockBookmarksReadService,
    );
  });

  it('embeds each owner active note on the article list via a single bulk lookup', async () => {
    mockService.listArticles.mockResolvedValue({
      articles: [articleA, articleB],
      total: 2,
    });
    const noteA: Note = {
      id: 'note-a',
      user_id: userId,
      source_type: 'article',
      source_id: articleA.id,
      content: 'Note on A',
      created_at: new Date('2026-05-17T12:00:00.000Z'),
      updated_at: new Date('2026-05-17T12:05:00.000Z'),
    };
    mockNotesReadService.getActiveNotesBySourceIds.mockResolvedValue(
      new Map([[articleA.id, noteA]]),
    );

    const result = await query.execute(userId, {});

    expect(
      mockNotesReadService.getActiveNotesBySourceIds,
    ).toHaveBeenCalledTimes(1);
    expect(mockNotesReadService.getActiveNotesBySourceIds).toHaveBeenCalledWith(
      userId,
      'article',
      [articleA.id, articleB.id],
    );
    expect(result?.articles).toHaveLength(2);
    expect(result?.articles[0].note).toEqual({
      id: 'note-a',
      content: 'Note on A',
      created_at: new Date('2026-05-17T12:00:00.000Z'),
      updated_at: new Date('2026-05-17T12:05:00.000Z'),
    });
    expect(result?.articles[1].note).toBeNull();
    expect(result?.articles[0].note).not.toHaveProperty('user_id');
    expect(result?.articles[0].note).not.toHaveProperty('source_id');
    expect(result?.articles[0].note).not.toHaveProperty('source_type');
  });

  it('sets note to null for every article when no active notes exist', async () => {
    mockService.listArticles.mockResolvedValue({
      articles: [articleA, articleB],
      total: 2,
    });

    const result = await query.execute(userId, {});

    expect(result?.articles.map((article) => article.note)).toEqual([
      null,
      null,
    ]);
  });

  it('skips the note lookup and returns null notes when there is no user (api-key path)', async () => {
    mockService.listArticles.mockResolvedValue({
      articles: [articleA, articleB],
      total: 2,
    });

    const result = await query.execute(undefined, {});

    expect(
      mockNotesReadService.getActiveNotesBySourceIds,
    ).not.toHaveBeenCalled();
    expect(result?.articles.map((article) => article.note)).toEqual([
      null,
      null,
    ]);
  });

  describe('is_bookmarked', () => {
    it('is true for a bookmarked article and false for an unbookmarked one, via a single bulk lookup', async () => {
      mockService.listArticles.mockResolvedValue({
        articles: [articleA, articleB],
        total: 2,
      });
      mockBookmarksReadService.getBookmarkedArticleIds.mockResolvedValue(
        new Set([articleA.id]),
      );

      const result = await query.execute(userId, {});

      expect(
        mockBookmarksReadService.getBookmarkedArticleIds,
      ).toHaveBeenCalledTimes(1);
      expect(
        mockBookmarksReadService.getBookmarkedArticleIds,
      ).toHaveBeenCalledWith(userId, [articleA.id, articleB.id]);
      expect(result?.articles.map((article) => article.is_bookmarked)).toEqual([
        true,
        false,
      ]);
    });

    it('asks only about the ids on the page, so bookmark count and recency cannot hide a flag', async () => {
      mockService.listArticles.mockResolvedValue({
        articles: [articleB],
        total: 500,
      });
      mockBookmarksReadService.getBookmarkedArticleIds.mockResolvedValue(
        new Set([articleB.id]),
      );

      const result = await query.execute(userId, { page: 7 });

      expect(
        mockBookmarksReadService.getBookmarkedArticleIds,
      ).toHaveBeenCalledWith(userId, [articleB.id]);
      expect(result?.articles[0].is_bookmarked).toBe(true);
    });

    it('is false for every article when the user has none bookmarked', async () => {
      mockService.listArticles.mockResolvedValue({
        articles: [articleA, articleB],
        total: 2,
      });

      const result = await query.execute(userId, {});

      expect(result?.articles.map((article) => article.is_bookmarked)).toEqual([
        false,
        false,
      ]);
    });

    it('skips the bookmark lookup and returns false when there is no user (api-key path)', async () => {
      mockService.listArticles.mockResolvedValue({
        articles: [articleA, articleB],
        total: 2,
      });

      const result = await query.execute(undefined, {});

      expect(
        mockBookmarksReadService.getBookmarkedArticleIds,
      ).not.toHaveBeenCalled();
      expect(result?.articles.map((article) => article.is_bookmarked)).toEqual([
        false,
        false,
      ]);
    });

    it('reports the real bookmark state under archiveScope=archived', async () => {
      mockService.listArticles.mockResolvedValue({
        articles: [articleA],
        total: 1,
      });
      mockBookmarksReadService.getBookmarkedArticleIds.mockResolvedValue(
        new Set([articleA.id]),
      );

      const result = await query.execute(userId, { archiveScope: 'archived' });

      expect(result?.articles[0].is_bookmarked).toBe(true);
    });
  });

  it('passes has_audio through unchanged from the service row to each response item', async () => {
    mockService.listArticles.mockResolvedValue({
      articles: [articleA, articleB],
      total: 2,
    });

    const result = await query.execute(userId, {});

    expect(result?.articles.map((article) => article.has_audio)).toEqual([
      true,
      false,
    ]);
  });

  it('passes the request filter to the read and returns the source options', async () => {
    mockService.listArticles.mockResolvedValue({
      articles: [articleA],
      total: 1,
    });

    const result = await query.execute(userId, {
      feedSource: 'Will Larson',
      preset: 'last_week',
    });

    expect(mockService.listArticles).toHaveBeenCalledWith(
      expect.objectContaining({
        feedSource: 'Will Larson',
        preset: 'last_week',
        archiveScope: 'active',
      }),
      { page: 1, perPage: 20, sortBy: 'published_date', direction: 'desc' },
    );
    expect(result?.filters.feed_source).toBe('Will Larson');
    expect(result?.filters.preset).toBe('last_week');
    expect(result?.available_sources).toEqual(['Will Larson']);
  });

  it('splits one request carrying filter and page fields into the filter and page arguments', async () => {
    mockService.listArticles.mockResolvedValue({
      articles: [articleA],
      total: 45,
    });

    const result = await query.execute(userId, {
      category: 'news',
      searchTerm: 'rust',
      page: 2,
      perPage: 10,
      sortBy: 'impact_rating',
      direction: 'asc',
    });

    expect(mockService.listArticles).toHaveBeenCalledWith(
      expect.objectContaining({
        searchTerm: 'rust',
        category: 'news',
        archiveScope: 'active',
      }),
      { page: 2, perPage: 10, sortBy: 'impact_rating', direction: 'asc' },
    );
    expect(result?.pagination).toEqual(
      expect.objectContaining({ page: 2, per_page: 10, total_pages: 5 }),
    );
  });

  it('scopes the source options to the requested archive scope', async () => {
    mockService.listArticles.mockResolvedValue({
      articles: [],
      total: 2,
    });

    await query.execute(userId, { archiveScope: 'archived' });

    expect(mockService.getDistinctFeedSources).toHaveBeenCalledWith('archived');
  });

  describe('filters echo', () => {
    beforeEach(() => {
      mockService.listArticles.mockResolvedValue({ articles: [], total: 0 });
    });

    it('echoes every unset filter as an empty string, not undefined', async () => {
      const result = await query.execute(userId, {});

      expect(result?.filters).toEqual({
        sort_by: 'published_date',
        direction: 'desc',
        feed_profile: '',
        feed_source: '',
        search_term: '',
        start_date: '',
        end_date: '',
        preset: '',
        category: '',
      });
    });

    it('echoes every set filter unchanged', async () => {
      const result = await query.execute(userId, {
        feedProfile: FeedProfile.TECHNOLOGY,
        feedSource: 'Will Larson',
        searchTerm: 'rust',
        startDate: '2026-01-01',
        endDate: '2026-01-31',
        preset: 'last_week',
        category: 'news',
        sortBy: 'impact_rating',
        direction: 'asc',
      });

      expect(result?.filters).toEqual({
        sort_by: 'impact_rating',
        direction: 'asc',
        feed_profile: FeedProfile.TECHNOLOGY,
        feed_source: 'Will Larson',
        search_term: 'rust',
        start_date: '2026-01-01',
        end_date: '2026-01-31',
        preset: 'last_week',
        category: 'news',
      });
    });
  });
});
