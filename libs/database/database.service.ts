import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ClientBase, Pool, QueryResult } from 'pg';
import {
  DatabaseConnection,
  PreparedStatement,
  RunCallback,
  RunCallbackContext,
  RunResult,
  SqlParams,
} from './database.interface';
import { typeParsers } from './type-parsers';

// Numbers every `?` left to right into the $1, $2 form pg accepts. It does not
// parse the SQL, so a `?` that is not a placeholder gets numbered too and
// shifts every later parameter. Two cases to avoid:
//
//   LIKE '%?%'   a ? inside a string literal. Pass the pattern as a parameter
//                instead: `LIKE ?` with '%?%' in the params array.
//   ? ?| ?&      the jsonb operators. Use jsonb_exists, jsonb_exists_any or
//                jsonb_exists_all instead.
//
// libs/database/database.service.spec.ts pins both. See issue #79.
function convertPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => {
    index++;
    return `$${index}`;
  });
}

type Queryable = Pick<ClientBase, 'query'>;

class PostgresConnection implements DatabaseConnection {
  constructor(
    private queryable: Queryable,
    private end: (callback: (err?: Error) => void) => void,
  ) {}

  prepare(sql: string): PreparedStatement {
    return new PostgresPreparedStatement(this.queryable, sql);
  }

  run(sql: string, params?: SqlParams, callback?: RunCallback): RunResult {
    const result: RunResult = {};

    let querySql = sql;
    const isInsert = /^\s*INSERT\s+/i.test(sql.trim());
    if (isInsert && !/RETURNING/i.test(sql)) {
      querySql = sql.replace(/;?\s*$/, '') + ' RETURNING id';
    }

    querySql = convertPlaceholders(querySql);

    this.queryable.query(
      querySql,
      params || [],
      (err: Error | null, res?: QueryResult) => {
        if (res) {
          if (isInsert && res.rows[0]?.id) {
            result.lastID = String(res.rows[0].id);
          }

          result.changes = res.rowCount || 0;
        }
        if (callback) {
          const callbackContext: RunCallbackContext = {
            lastID: result.lastID,
            changes: result.changes,
          };
          callback.call(callbackContext, err);
        }
      },
    );
    return result;
  }

  all<T = unknown>(
    sql: string,
    params?: SqlParams,
    callback?: (err: Error | null, rows?: T[]) => void,
  ): void {
    const querySql = convertPlaceholders(sql);

    this.queryable.query(
      querySql,
      params || [],
      (err: Error | null, res?: QueryResult) => {
        if (callback) {
          callback(err, err ? undefined : (res?.rows as T[] | undefined));
        }
      },
    );
  }

  get<T = unknown>(
    sql: string,
    params?: SqlParams,
    callback?: (err: Error | null, row?: T) => void,
  ): void {
    const querySql = convertPlaceholders(sql);

    this.queryable.query(
      querySql,
      params || [],
      (err: Error | null, res?: QueryResult) => {
        if (callback) {
          callback(err, err ? undefined : res?.rows[0]);
        }
      },
    );
  }

  serialize(callback: () => void): void {
    callback();
  }

  close(callback?: (err: Error | null) => void): void {
    this.end((err?: Error) => {
      if (callback) {
        callback(err || null);
      }
    });
  }
}

class PostgresPreparedStatement implements PreparedStatement {
  constructor(
    private queryable: Queryable,
    private sql: string,
  ) {}

  run(params: SqlParams, callback?: RunCallback): RunResult {
    const result: RunResult = {};

    // Modify SQL to include RETURNING id for INSERT statements
    let querySql = this.sql;
    const isInsert = /^\s*INSERT\s+/i.test(this.sql.trim());
    if (isInsert && !/RETURNING/i.test(this.sql)) {
      querySql = this.sql.replace(/;?\s*$/, '') + ' RETURNING id';
    }

    querySql = convertPlaceholders(querySql);

    this.queryable.query(
      querySql,
      params,
      (err: Error | null, res?: QueryResult) => {
        if (res) {
          if (isInsert && res.rows[0]?.id) {
            result.lastID = String(res.rows[0].id);
          }
          result.changes = res.rowCount || 0;
        }

        if (callback) {
          const callbackContext: RunCallbackContext = {
            lastID: result.lastID,
            changes: result.changes,
          };
          callback.call(callbackContext, err);
        }
      },
    );
    return result;
  }

  finalize(callback?: (err: Error | null) => void): void {
    if (callback) {
      callback(null);
    }
  }
}

// Reads process.env directly rather than going through ConfigService:
// ConfigService depends on YoutubeChannelsService, which depends on
// DatabaseService, so importing ConfigService here creates a circular import
// (Nest resolves the constructor param as `Object` and DI fails). Mirrors the
// same constraint in typeorm.config.ts.
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private pool: Pool | null = null;

  async initDb(): Promise<void> {
    const connectionString =
      process.env.DATABASE_URL ||
      (() => {
        const dbUser =
          process.env.DATABASE_USER || process.env.PGUSER || 'postgres';
        const dbPassword =
          process.env.DATABASE_PASSWORD || process.env.PGPASSWORD || '';
        const dbHost =
          process.env.DATABASE_HOST || process.env.PGHOST || 'localhost';
        const dbPort =
          process.env.DATABASE_PORT || process.env.PGPORT || '5432';
        const dbName =
          process.env.DATABASE_NAME || process.env.PGDATABASE || 'meridian';

        const encodedUser = encodeURIComponent(dbUser);
        const encodedPassword = encodeURIComponent(dbPassword);
        return `postgresql://${encodedUser}:${encodedPassword}@${dbHost}:${dbPort}/${dbName}`;
      })();

    console.log('  Connecting to PostgreSQL database using connection string');

    this.pool = new Pool({
      connectionString,
      ssl:
        process.env.DATABASE_SSL === 'true'
          ? { rejectUnauthorized: false }
          : false,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
      types: typeParsers,
    });

    try {
      const client = await this.pool.connect();
      console.log('Connected to PostgreSQL database');
      client.release();
    } catch (err) {
      console.error('Error connecting to PostgreSQL:', err);
      throw err;
    }
  }

  getDbConnection(): DatabaseConnection {
    const pool = this.requirePool();
    return new PostgresConnection(pool, (callback) => pool.end(callback));
  }

  async transaction<T>(
    work: (db: DatabaseConnection) => Promise<T>,
  ): Promise<T> {
    const client = await this.requirePool().connect();
    const db = new PostgresConnection(client, (callback) =>
      callback(
        new Error('A transaction connection closes when its transaction ends'),
      ),
    );

    try {
      await client.query('BEGIN');
      const result = await work(db);
      await client.query('COMMIT');
      client.release();
      return result;
    } catch (err) {
      // pg destroys a client released with an error instead of pooling it: https://node-postgres.com/apis/pool#releasing-clients
      await client.query('ROLLBACK').then(
        () => client.release(),
        (rollbackErr: Error) => {
          console.error('Error rolling back transaction:', rollbackErr);
          client.release(rollbackErr);
        },
      );
      throw err;
    }
  }

  private requirePool(): Pool {
    if (!this.pool) {
      throw new Error('Database not initialized. Call initDb() first.');
    }
    return this.pool;
  }

  async closeDb(): Promise<void> {
    if (!this.pool) {
      return;
    }

    try {
      await this.pool.end();
      console.log('PostgreSQL database connection closed');
      this.pool = null;
    } catch (err) {
      console.error('Error closing PostgreSQL connection:', err);
      throw err;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.closeDb();
  }
}
