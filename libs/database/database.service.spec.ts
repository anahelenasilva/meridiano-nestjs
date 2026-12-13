import { Pool } from 'pg';
import { DatabaseService } from './database.service';
import { mockPoolInstance, useDatabaseService } from './test-helpers';
import { typeParsers } from './type-parsers';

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
});
