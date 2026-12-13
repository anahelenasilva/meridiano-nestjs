import { DatabaseService } from './database.service';
import { queryOne } from './query-helpers';
import { mockPoolInstance, useDatabaseService } from './test-helpers';

jest.mock('pg', () => {
  return {
    ...jest.requireActual<typeof import('pg')>('pg'),
    Pool: jest.fn(),
  };
});

describe('DatabaseService', () => {
  const getService = useDatabaseService();
  let service: DatabaseService;

  beforeEach(() => {
    service = getService();
  });

  describe('placeholder conversion', () => {
    async function queriedSql(sql: string): Promise<string> {
      await service.initDb();
      service.getDbConnection().all(sql, []);

      return mockPoolInstance.query.mock.calls[0][0];
    }

    it('numbers each ? left to right', async () => {
      const converted = await queriedSql(
        'SELECT id FROM articles WHERE feed = ? AND rating >= ? LIMIT ?',
      );

      expect(converted).toBe(
        'SELECT id FROM articles WHERE feed = $1 AND rating >= $2 LIMIT $3',
      );
    });

    it('runs LIKE with a ? inside a string literal and one parameter, and gets the matching row', async () => {
      const rows = [
        { id: 'article-1', title: 'Why?' },
        { id: 'article-2', title: 'Why?' },
      ];
      mockPoolInstance.query.mockImplementation(((
        sql: string,
        params: string[],
        callback: (err: Error | null, res: { rows: unknown[] }) => void,
      ) => {
        const expectedSql =
          "SELECT id, title FROM articles WHERE title LIKE '%?%' AND id = $1";
        callback(null, {
          rows:
            sql === expectedSql
              ? rows.filter((row) => row.id === params[0])
              : [],
        });
      }) as never);
      await service.initDb();

      const row = await queryOne(
        service.getDbConnection(),
        "SELECT id, title FROM articles WHERE title LIKE '%?%' AND id = ?",
        ['article-2'],
      );

      expect(row).toEqual({ id: 'article-2', title: 'Why?' });
    });

    it.each([
      [
        'a doubled quote in a literal',
        "SELECT 'it''s ?' AS t, ?",
        "SELECT 'it''s ?' AS t, $1",
      ],
      [
        'an escape string',
        "SELECT E'it\\'s ?' AS t, ?",
        "SELECT E'it\\'s ?' AS t, $1",
      ],
      [
        'a quoted identifier',
        'SELECT "a?b" FROM t WHERE id = ?',
        'SELECT "a?b" FROM t WHERE id = $1',
      ],
      [
        'a dollar-quoted string',
        'SELECT $$?$$, $tag$ ? $tag$, ?',
        'SELECT $$?$$, $tag$ ? $tag$, $1',
      ],
      [
        'a line comment',
        'SELECT 1 -- why?\nWHERE id = ?',
        'SELECT 1 -- why?\nWHERE id = $1',
      ],
      [
        'a block comment',
        'SELECT /* ? */ id FROM t WHERE id = ?',
        'SELECT /* ? */ id FROM t WHERE id = $1',
      ],
      [
        'the jsonb ?| operator',
        'SELECT id FROM t WHERE tags ?| ? AND id = ?',
        'SELECT id FROM t WHERE tags ?| $1 AND id = $2',
      ],
      [
        'the jsonb ?& operator',
        'SELECT id FROM t WHERE tags ?& ? AND id = ?',
        'SELECT id FROM t WHERE tags ?& $1 AND id = $2',
      ],
    ])('leaves a ? inside %s alone', async (_case, sql, expected) => {
      expect(await queriedSql(sql)).toBe(expected);
    });

    it.each([
      ['||', 'SELECT ?||? AS t', 'SELECT $1||$2 AS t'],
      [
        '&&',
        'SELECT id FROM t WHERE tags ?&&? ',
        'SELECT id FROM t WHERE tags $1&&$2 ',
      ],
    ])('numbers a ? directly followed by %s', async (_op, sql, expected) => {
      expect(await queriedSql(sql)).toBe(expected);
    });

    it('rejects SQL that mixes a native $n placeholder with a ?', async () => {
      await service.initDb();

      expect(() =>
        service.getDbConnection().all('SELECT $1, ?', ['a', 'b']),
      ).toThrow(
        new Error(
          'SQL mixes ? and $n placeholders, so their numbers would collide: SELECT $1, ?',
        ),
      );
      expect(mockPoolInstance.query).not.toHaveBeenCalled();
    });

    it.each([
      ['native $n placeholders', 'SELECT $1, $2', 'SELECT $1, $2'],
      ['a $n inside a literal', "SELECT '$1', ?", "SELECT '$1', $1"],
      [
        'an identifier holding $ before a ?',
        'SELECT a$x$ FROM t WHERE id = ? AND b = $x$',
        'SELECT a$x$ FROM t WHERE id = $1 AND b = $x$',
      ],
    ])('passes %s through', async (_case, sql, expected) => {
      expect(await queriedSql(sql)).toBe(expected);
    });
  });
});
