import { Test, TestingModule } from '@nestjs/testing';
import { mock } from 'jest-mock-extended';
import { Pool } from 'pg';
import { DatabaseConnection, RunCallbackContext } from './database.interface';
import { DatabaseService } from './database.service';
import { queryOne } from './query-helpers';
import { typeParsers } from './type-parsers';

const mockPoolInstance = mock<Pool>();

jest.mock('pg', () => {
  return {
    ...jest.requireActual<typeof import('pg')>('pg'),
    Pool: jest.fn(),
  };
});

describe('DatabaseService', () => {
  let service: DatabaseService;
  let originalEnvState: {
    DATABASE_URL?: { value: string; existed: boolean };
    DATABASE_USER?: { value: string; existed: boolean };
    DATABASE_PASSWORD?: { value: string; existed: boolean };
    DATABASE_HOST?: { value: string; existed: boolean };
    DATABASE_PORT?: { value: string; existed: boolean };
    DATABASE_NAME?: { value: string; existed: boolean };
  };

  beforeEach(async () => {
    jest.mocked(Pool).mockImplementation(() => mockPoolInstance);

    originalEnvState = {
      DATABASE_URL: {
        value: process.env.DATABASE_URL ?? '',
        existed: 'DATABASE_URL' in process.env,
      },
      DATABASE_USER: {
        value: process.env.DATABASE_USER ?? '',
        existed: 'DATABASE_USER' in process.env,
      },
      DATABASE_PASSWORD: {
        value: process.env.DATABASE_PASSWORD ?? '',
        existed: 'DATABASE_PASSWORD' in process.env,
      },
      DATABASE_HOST: {
        value: process.env.DATABASE_HOST ?? '',
        existed: 'DATABASE_HOST' in process.env,
      },
      DATABASE_PORT: {
        value: process.env.DATABASE_PORT ?? '',
        existed: 'DATABASE_PORT' in process.env,
      },
      DATABASE_NAME: {
        value: process.env.DATABASE_NAME ?? '',
        existed: 'DATABASE_NAME' in process.env,
      },
    };

    process.env.DATABASE_USER = 'fake-test-user';
    process.env.DATABASE_PASSWORD = 'fake-test-password';
    process.env.DATABASE_HOST = 'localhost';
    process.env.DATABASE_PORT = '5432';
    process.env.DATABASE_NAME = 'fake-test-db';

    const module: TestingModule = await Test.createTestingModule({
      providers: [DatabaseService],
    }).compile();

    service = module.get<DatabaseService>(DatabaseService);

    const mockClient = mock<{ release: () => void }>();
    mockPoolInstance.connect.mockResolvedValue(mockClient as never);
  });

  afterEach(() => {
    if (originalEnvState.DATABASE_URL?.existed) {
      process.env.DATABASE_URL = originalEnvState.DATABASE_URL.value;
    } else {
      delete process.env.DATABASE_URL;
    }

    if (originalEnvState.DATABASE_USER?.existed) {
      process.env.DATABASE_USER = originalEnvState.DATABASE_USER.value;
    } else {
      delete process.env.DATABASE_USER;
    }

    if (originalEnvState.DATABASE_PASSWORD?.existed) {
      process.env.DATABASE_PASSWORD = originalEnvState.DATABASE_PASSWORD.value;
    } else {
      delete process.env.DATABASE_PASSWORD;
    }

    if (originalEnvState.DATABASE_HOST?.existed) {
      process.env.DATABASE_HOST = originalEnvState.DATABASE_HOST.value;
    } else {
      delete process.env.DATABASE_HOST;
    }

    if (originalEnvState.DATABASE_PORT?.existed) {
      process.env.DATABASE_PORT = originalEnvState.DATABASE_PORT.value;
    } else {
      delete process.env.DATABASE_PORT;
    }

    if (originalEnvState.DATABASE_NAME?.existed) {
      process.env.DATABASE_NAME = originalEnvState.DATABASE_NAME.value;
    } else {
      delete process.env.DATABASE_NAME;
    }
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('initDb', () => {
    it('should initialize database connection and release the test client', async () => {
      const client = { release: jest.fn() };
      mockPoolInstance.connect.mockResolvedValue(client as never);

      await service.initDb();

      expect(mockPoolInstance.connect).toHaveBeenCalledTimes(1);
      expect(client.release).toHaveBeenCalledTimes(1);
    });

    it('should use DATABASE_URL if provided', async () => {
      process.env.DATABASE_URL =
        'postgresql://fake-user:fake-password@fake-host:5432/fake-db';

      await service.initDb();

      expect(Pool).toHaveBeenCalledWith(
        expect.objectContaining({
          connectionString:
            'postgresql://fake-user:fake-password@fake-host:5432/fake-db',
        }),
      );
    });

    it('should build connection string from environment variables', async () => {
      delete process.env.DATABASE_URL;
      process.env.DATABASE_USER = 'fake-test-user';
      process.env.DATABASE_PASSWORD = 'fake-test-password';
      process.env.DATABASE_HOST = 'fake-test-host';
      process.env.DATABASE_PORT = '5433';
      process.env.DATABASE_NAME = 'fake-test-db';

      await service.initDb();

      expect(Pool).toHaveBeenCalledWith(
        expect.objectContaining({
          connectionString: expect.stringContaining('fake-test-user'),
        }),
      );
    });

    it('should pass the type parsers to the Pool', async () => {
      await service.initDb();

      expect(Pool).toHaveBeenCalledWith(
        expect.objectContaining({ types: typeParsers }),
      );
    });

    it('should handle connection errors', async () => {
      const error = new Error('Connection failed');
      mockPoolInstance.connect.mockRejectedValueOnce(error as unknown as never);

      await expect(service.initDb()).rejects.toThrow(
        new Error('Connection failed'),
      );
    });
  });

  describe('getDbConnection', () => {
    it('should return database connection after initialization', async () => {
      await service.initDb();
      const connection = service.getDbConnection();

      expect(connection).toBeDefined();
      expect(connection).toHaveProperty('prepare');
      expect(connection).toHaveProperty('run');
      expect(connection).toHaveProperty('all');
      expect(connection).toHaveProperty('get');
    });

    it('should throw error if database not initialized', () => {
      expect(() => service.getDbConnection()).toThrow(
        new Error('Database not initialized. Call initDb() first.'),
      );
    });
  });

  describe('closeDb', () => {
    it('should close database connection', async () => {
      mockPoolInstance.end.mockResolvedValue(undefined as unknown as never);

      await service.initDb();
      await service.closeDb();

      expect(mockPoolInstance.end).toHaveBeenCalledTimes(1);
    });

    it('should handle close errors gracefully', async () => {
      const error = new Error('Close failed');
      mockPoolInstance.end.mockRejectedValueOnce(error as unknown as never);

      await service.initDb();
      await expect(service.closeDb()).rejects.toThrow(
        new Error('Close failed'),
      );
    });

    it('should not throw if database not initialized', async () => {
      await expect(service.closeDb()).resolves.not.toThrow();
    });

    it('should end the pool only once when closed twice', async () => {
      mockPoolInstance.end.mockResolvedValue(undefined as unknown as never);

      await service.initDb();
      await service.closeDb();
      await service.closeDb();

      expect(mockPoolInstance.end).toHaveBeenCalledTimes(1);
    });
  });

  describe('onModuleDestroy', () => {
    it('should close database connection', async () => {
      mockPoolInstance.end.mockResolvedValue(undefined as unknown as never);

      await service.initDb();
      await service.onModuleDestroy();

      expect(mockPoolInstance.end).toHaveBeenCalledTimes(1);
    });

    it('should handle errors during destroy', async () => {
      const error = new Error('Destroy failed');
      mockPoolInstance.end.mockRejectedValueOnce(error as unknown as never);

      await service.initDb();
      await expect(service.onModuleDestroy()).rejects.toThrow(
        new Error('Destroy failed'),
      );
    });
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

  describe('connection string defaults', () => {
    it('falls back to the PG* variables', async () => {
      jest.replaceProperty(process, 'env', {
        PGUSER: 'pg-user',
        PGPASSWORD: 'fake-pg-password',
        PGHOST: 'pg-host',
        PGPORT: '6543',
        PGDATABASE: 'pg-db',
      });

      await service.initDb();

      expect(Pool).toHaveBeenCalledWith(
        expect.objectContaining({
          connectionString:
            'postgresql://pg-user:fake-pg-password@pg-host:6543/pg-db',
          ssl: false,
        }),
      );
    });

    it('uses localhost defaults with no variables, and SSL when DATABASE_SSL is true', async () => {
      jest.replaceProperty(process, 'env', { DATABASE_SSL: 'true' });

      await service.initDb();

      expect(Pool).toHaveBeenCalledWith(
        expect.objectContaining({
          connectionString: 'postgresql://postgres:@localhost:5432/meridian',
          ssl: { rejectUnauthorized: false },
        }),
      );
    });
  });

  describe('connection', () => {
    type QueryCallback = (
      err: Error | null,
      res?: { rows: unknown[]; rowCount: number | null },
    ) => void;

    function poolAnswers(
      err: Error | null,
      res?: { rows: unknown[]; rowCount: number | null },
    ): void {
      mockPoolInstance.query.mockImplementation(((
        _sql: string,
        _params: unknown[],
        callback: QueryCallback,
      ) => callback(err, res)) as never);
    }

    async function connection() {
      await service.initDb();
      return service.getDbConnection();
    }

    function recordRunCallback() {
      const seen: { err: Error | null; changes?: number }[] = [];
      function callback(this: RunCallbackContext, err: Error | null) {
        seen.push({ err, changes: this.changes });
      }
      return { seen, callback };
    }

    it('run sends [] when given no params and passes the row count to the callback', async () => {
      poolAnswers(null, { rows: [], rowCount: 3 });
      const db = await connection();
      const { seen, callback } = recordRunCallback();

      const result = db.run('DELETE FROM t', undefined, callback);

      expect(mockPoolInstance.query.mock.calls[0][1]).toEqual([]);
      expect(seen).toStrictEqual([{ err: null, changes: 3 }]);
      expect(result).toStrictEqual({ changes: 3 });
    });

    it.each([
      ['run', (db: DatabaseConnection, sql: string) => db.run(sql, ['c1'])],
      [
        'prepare().run',
        (db: DatabaseConnection, sql: string) => db.prepare(sql).run(['c1']),
      ],
    ])(
      '%s sends an INSERT as written, without appending RETURNING',
      async (_method, send) => {
        const db = await connection();

        send(db, 'INSERT INTO channel_categories (channel_id) VALUES (?)');

        expect(mockPoolInstance.query.mock.calls[0][0]).toBe(
          'INSERT INTO channel_categories (channel_id) VALUES ($1)',
        );
      },
    );

    it('run reports 0 changes for a null row count and passes the error on', async () => {
      const error = new Error('boom');
      poolAnswers(error, { rows: [], rowCount: null });
      const db = await connection();
      const { seen, callback } = recordRunCallback();

      db.run('DELETE FROM t', [], callback);

      expect(seen).toStrictEqual([{ err: error, changes: 0 }]);
    });

    it('all and get send [] when given no params', async () => {
      poolAnswers(null, { rows: [], rowCount: 0 });
      const db = await connection();

      db.all('SELECT 1');
      db.get('SELECT 1');

      expect(mockPoolInstance.query.mock.calls[0][1]).toEqual([]);
      expect(mockPoolInstance.query.mock.calls[1][1]).toEqual([]);
    });

    it('get returns the first row', async () => {
      poolAnswers(null, { rows: [{ id: 'a' }, { id: 'b' }], rowCount: 2 });
      const db = await connection();
      const callback = jest.fn();

      db.get('SELECT id FROM t WHERE id = ?', ['a'], callback);

      expect(mockPoolInstance.query.mock.calls[0][0]).toBe(
        'SELECT id FROM t WHERE id = $1',
      );
      expect(callback).toHaveBeenCalledWith(null, { id: 'a' });
    });

    it.each(['all', 'get'] as const)(
      '%s passes the error and no rows on failure',
      async (method) => {
        const error = new Error('boom');
        poolAnswers(error, { rows: [{ id: 'a' }], rowCount: 1 });
        const db = await connection();
        const callback = jest.fn();

        db[method]('SELECT id FROM t', [], callback);

        expect(callback).toHaveBeenCalledWith(error, undefined);
      },
    );

    it('prepare().run converts placeholders and passes the row count to the callback', async () => {
      poolAnswers(null, { rows: [], rowCount: 2 });
      const db = await connection();
      const { seen, callback } = recordRunCallback();

      const statement = db.prepare('UPDATE t SET v = ? WHERE k = ?');
      const result = statement.run(['v', 'k'], callback);

      expect(mockPoolInstance.query.mock.calls[0][0]).toBe(
        'UPDATE t SET v = $1 WHERE k = $2',
      );
      expect(mockPoolInstance.query.mock.calls[0][1]).toEqual(['v', 'k']);
      expect(seen).toStrictEqual([{ err: null, changes: 2 }]);
      expect(result).toStrictEqual({ changes: 2 });
    });

    it('prepare().run reports 0 changes for a null row count and passes the error on', async () => {
      const error = new Error('boom');
      poolAnswers(error, { rows: [], rowCount: null });
      const db = await connection();
      const { seen, callback } = recordRunCallback();

      db.prepare('DELETE FROM t').run([], callback);

      expect(seen).toStrictEqual([{ err: error, changes: 0 }]);
    });

    it('finalize calls back with no error', async () => {
      const db = await connection();
      const callback = jest.fn();

      db.prepare('SELECT 1').finalize(callback);

      expect(callback).toHaveBeenCalledWith(null);
    });

    it('serialize runs the callback', async () => {
      const db = await connection();
      const callback = jest.fn();

      db.serialize(callback);

      expect(callback).toHaveBeenCalledTimes(1);
    });

    it.each([
      [new Error('end failed'), new Error('end failed')],
      [undefined, null],
    ])('close passes %p from pool.end as %p', async (endError, expected) => {
      mockPoolInstance.end.mockImplementation(((
        callback: (err?: Error) => void,
      ) => callback(endError)) as never);
      const db = await connection();
      const callback = jest.fn();

      db.close(callback);

      expect(callback).toHaveBeenCalledWith(expected);
    });
  });
});
