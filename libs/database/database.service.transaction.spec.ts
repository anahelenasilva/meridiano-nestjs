import { mock } from 'jest-mock-extended';
import { PoolClient } from 'pg';
import { DatabaseService } from './database.service';
import { execute } from './query-helpers';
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
      clientAnswers({ 'INSERT INTO t (id) VALUES ($1)': failure });

      await expect(
        service.transaction((db) =>
          execute(db, 'INSERT INTO t (id) VALUES (?)', ['a']),
        ),
      ).rejects.toBe(failure);

      expect(statements).toEqual([
        'BEGIN',
        'INSERT INTO t (id) VALUES ($1)',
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
});
