import { ArticleCategory } from './article.entity';
import { articleColumns, ArticleRow, mapArticleRow } from './article-row';

const SELECTED_COLUMNS = [
  'id',
  'url',
  'title',
  'published_date',
  'feed_source',
  'feed_profile',
  'raw_content',
  'processed_content',
  'impact_rating',
  'image_url',
  'categories',
  'custom_prompt',
  'created_at',
  'archived_at',
];

function makeRow(overrides: Partial<ArticleRow> = {}): ArticleRow {
  return {
    id: 'article-1',
    url: 'https://example.com/a',
    title: 'Title',
    published_date: '2026-01-01T10:00:00.000Z',
    feed_source: 'Example',
    raw_content: 'raw',
    feed_profile: 'technology',
    created_at: '2026-01-02T10:00:00.000Z',
    ...overrides,
  };
}

describe('articleColumns', () => {
  it('lists every article column except embedding, comma-separated', () => {
    expect(articleColumns()).toBe(SELECTED_COLUMNS.join(', '));
  });

  it('prefixes each column with the alias', () => {
    expect(articleColumns('a')).toBe(
      SELECTED_COLUMNS.map((column) => `a.${column}`).join(', '),
    );
  });
});

describe('mapArticleRow', () => {
  it('parses dates and the categories JSON', () => {
    const article = mapArticleRow(
      makeRow({
        categories: JSON.stringify([ArticleCategory.NEWS]),
        archived_at: '2026-01-03T10:00:00.000Z',
      }),
    );

    expect(article).toStrictEqual(
      expect.objectContaining({
        published_date: new Date('2026-01-01T10:00:00.000Z'),
        created_at: new Date('2026-01-02T10:00:00.000Z'),
        categories: [ArticleCategory.NEWS],
        archived_at: new Date('2026-01-03T10:00:00.000Z'),
      }),
    );
  });

  it('maps absent categories to undefined and absent archived_at to null', () => {
    const article = mapArticleRow(makeRow());

    expect(article.categories).toBeUndefined();
    expect(article.archived_at).toBeNull();
  });

  it('names the article when its categories JSON does not parse', () => {
    expect(() => mapArticleRow(makeRow({ categories: 'not json' }))).toThrow(
      /^Error parsing categories of article Title \(article-1\): /,
    );
  });
});
