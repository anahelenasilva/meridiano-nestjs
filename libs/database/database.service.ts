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

const ESCAPE_STRING = /(?<![\w$])[eE]'(?:[^'\\]|\\[\s\S])*'/;
const STRING_LITERAL = /'[^']*'/;
const QUOTED_IDENTIFIER = /"[^"]*"/;
const DOLLAR_QUOTED = /(?<![\w$])\$(?<tag>[A-Za-z_]\w*)?\$[\s\S]*?\$\k<tag>\$/;
const LINE_COMMENT = /--[^\n]*/;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//;
const JSONB_ANY_KEY = /\?\|(?!\|)/;
const JSONB_ALL_KEYS = /\?&(?!&)/;
const NATIVE_PLACEHOLDER = /(?<![\w$])\$\d+/;
const PLACEHOLDER = /\?/;

const SQL_TOKEN = new RegExp(
  [
    ESCAPE_STRING,
    STRING_LITERAL,
    QUOTED_IDENTIFIER,
    DOLLAR_QUOTED,
    LINE_COMMENT,
    BLOCK_COMMENT,
    JSONB_ANY_KEY,
    JSONB_ALL_KEYS,
    NATIVE_PLACEHOLDER,
    PLACEHOLDER,
  ]
    .map((token) => token.source)
    .join('|'),
  'g',
);

function convertPlaceholders(sql: string): string {
  let index = 0;
  let hasNativePlaceholder = false;
  const converted = sql.replace(SQL_TOKEN, (token) => {
    if (token === '?') return `$${++index}`;
    if (/^\$\d+$/.test(token)) hasNativePlaceholder = true;
    return token;
  });
  if (hasNativePlaceholder && index > 0) {
    throw new Error(
      `SQL mixes ? and $n placeholders, so their numbers would collide: ${sql}`,
    );
  }
  return converted;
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

    this.queryable.query(
      convertPlaceholders(sql),
      params || [],
      (err: Error | null, res?: QueryResult) => {
        if (res) {
          result.changes = res.rowCount || 0;
        }
        if (callback) {
          const callbackContext: RunCallbackContext = {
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
    this.queryable.query(
      convertPlaceholders(sql),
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
    this.queryable.query(
      convertPlaceholders(sql),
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

    this.queryable.query(
      convertPlaceholders(this.sql),
      params,
      (err: Error | null, res?: QueryResult) => {
        if (res) {
          result.changes = res.rowCount || 0;
        }

        if (callback) {
          const callbackContext: RunCallbackContext = {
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
