import { Test, TestingModule } from '@nestjs/testing';
import { mock } from 'jest-mock-extended';
import { Pool, PoolClient } from 'pg';
import { DatabaseService } from './database.service';
import { execute } from './query-helpers';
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
    it('should initialize database connection', async () => {
      await service.initDb();

      expect(mockPoolInstance.connect).toHaveBeenCalledTimes(1);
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

  describe('transaction', () => {
    const client = mock<PoolClient>();
    let statements: string[];

    function clientAnswers(failOn: Record<string, Error> = {}): void {
      statements = [];
      client.query.mockImplementation(((
        sql: string,
        _params?: unknown,
        callback?: (err: Error | null, res?: unknown) => void,
      ) => {
        statements.push(sql);
        const err = failOn[sql] ?? null;
        if (callback) {
          callback(err, err ? undefined : { rows: [], rowCount: 1 });
          return undefined;
        }
        return err ? Promise.reject(err) : Promise.resolve({ rows: [] });
      }) as never);
    }

    beforeEach(async () => {
      await service.initDb();
      mockPoolInstance.connect.mockResolvedValue(client as never);
    });

    it('runs the work between BEGIN and COMMIT on one client, then releases it', async () => {
      clientAnswers();

      const result = await service.transaction(async (db) => {
        await execute(db, 'DELETE FROM t WHERE id = ?', ['a']);
        return 'done';
      });

      expect(result).toBe('done');
      expect(statements).toEqual([
        'BEGIN',
        'DELETE FROM t WHERE id = $1',
        'COMMIT',
      ]);
      expect(mockPoolInstance.query).not.toHaveBeenCalled();
      expect(client.release).toHaveBeenCalledTimes(1);
      expect(client.release).toHaveBeenCalledWith();
    });

    it('rolls back and rethrows when the work fails', async () => {
      const failure = new Error('insert failed');
      clientAnswers({ 'INSERT INTO t (id) VALUES ($1) RETURNING id': failure });

      await expect(
        service.transaction((db) =>
          execute(db, 'INSERT INTO t (id) VALUES (?)', ['a']),
        ),
      ).rejects.toBe(failure);

      expect(statements).toEqual([
        'BEGIN',
        'INSERT INTO t (id) VALUES ($1) RETURNING id',
        'ROLLBACK',
      ]);
      expect(client.release).toHaveBeenCalledTimes(1);
      expect(client.release).toHaveBeenCalledWith();
    });

    it('rolls back and rethrows when COMMIT fails', async () => {
      const failure = new Error('commit failed');
      clientAnswers({ COMMIT: failure });

      await expect(service.transaction(() => Promise.resolve())).rejects.toBe(
        failure,
      );

      expect(statements).toEqual(['BEGIN', 'COMMIT', 'ROLLBACK']);
      expect(client.release).toHaveBeenCalledTimes(1);
      expect(client.release).toHaveBeenCalledWith();
    });

    it('rethrows the work error and discards the client when ROLLBACK fails', async () => {
      const failure = new Error('work failed');
      const rollbackFailure = new Error('rollback failed');
      clientAnswers({ ROLLBACK: rollbackFailure });
      const consoleError = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);

      await expect(
        service.transaction(() => Promise.reject(failure)),
      ).rejects.toBe(failure);

      expect(client.release).toHaveBeenCalledTimes(1);
      expect(client.release).toHaveBeenCalledWith(rollbackFailure);
      expect(consoleError).toHaveBeenCalledWith(
        'Error rolling back transaction:',
        rollbackFailure,
      );
    });

    it('refuses to close the transaction connection', async () => {
      clientAnswers();
      const close = jest.fn();

      await service.transaction((db) => {
        db.close(close);
        return Promise.resolve();
      });

      expect(close).toHaveBeenCalledWith(
        new Error('A transaction connection closes when its transaction ends'),
      );
      expect(mockPoolInstance.end).not.toHaveBeenCalled();
    });

    it('rejects before connecting when the database is not initialized', async () => {
      await service.closeDb();
      mockPoolInstance.connect.mockClear();

      await expect(
        service.transaction(() => Promise.resolve()),
      ).rejects.toThrow(
        new Error('Database not initialized. Call initDb() first.'),
      );
      expect(mockPoolInstance.connect).not.toHaveBeenCalled();
    });
  });

  describe('connection close', () => {
    it('ends the pool', async () => {
      mockPoolInstance.end.mockImplementation(((
        callback: (err?: Error) => void,
      ) => callback()) as never);
      const close = jest.fn();

      await service.initDb();
      service.getDbConnection().close(close);

      expect(mockPoolInstance.end).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledWith(null);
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

    // Shutdown calls closeDb twice: once from this service's onModuleDestroy,
    // then again from DatabaseModule.onModuleDestroy.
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

    // The documented limitation from issue #79: a ? inside a string literal is
    // numbered like a placeholder and shifts every parameter after it, so the
    // id below binds $2 while the caller passes it as the first parameter.
    // Pass the LIKE pattern as a parameter instead.
    it('rewrites a ? inside a string literal and shifts the parameters after it', async () => {
      const converted = await queriedSql(
        "SELECT id FROM articles WHERE title LIKE '%?%' AND id = ?",
      );

      expect(converted).toBe(
        "SELECT id FROM articles WHERE title LIKE '%$1%' AND id = $2",
      );
    });

    // Same cause as the literal case: jsonb ? ?| ?& read as placeholders.
    it('rewrites the jsonb ? operator', async () => {
      const converted = await queriedSql(
        "SELECT id FROM articles WHERE metadata ? 'author' AND id = ?",
      );

      expect(converted).toBe(
        "SELECT id FROM articles WHERE metadata $1 'author' AND id = $2",
      );
    });
  });
});
