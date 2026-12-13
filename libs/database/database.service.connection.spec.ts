import { DatabaseConnection, RunCallbackContext } from './database.interface';
import { DatabaseService } from './database.service';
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
