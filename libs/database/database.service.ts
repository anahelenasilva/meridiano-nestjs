import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, QueryResult } from 'pg';
import {
  DatabaseConnection,
  PreparedStatement,
  RunCallback,
  RunCallbackContext,
  RunResult,
  SqlParams,
} from './database.interface';
import { typeParsers } from './type-parsers';

const PLACEHOLDER_OR_SKIPPED =
  /(?<![\w$])[eE]'(?:[^'\\]|\\[\s\S])*'|'[^']*'|"[^"]*"|\$([A-Za-z_]\w*)?\$[\s\S]*?\$\1\$|--[^\n]*|\/\*[\s\S]*?\*\/|\?\|(?!\|)|\?&(?!&)|\?/g;

// A lone ? is always a placeholder, so the jsonb ? operator needs jsonb_exists.
function convertPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(PLACEHOLDER_OR_SKIPPED, (match) =>
    match === '?' ? `$${++index}` : match,
  );
}

class PostgresConnection implements DatabaseConnection {
  constructor(private pool: Pool) {}

  prepare(sql: string): PreparedStatement {
    return new PostgresPreparedStatement(this.pool, sql);
  }

  run(sql: string, params?: SqlParams, callback?: RunCallback): RunResult {
    const result: RunResult = {};

    this.pool.query(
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
    this.pool.query(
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
    this.pool.query(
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
    this.pool.end((err?: Error) => {
      if (callback) {
        callback(err || null);
      }
    });
  }
}

class PostgresPreparedStatement implements PreparedStatement {
  constructor(
    private pool: Pool,
    private sql: string,
  ) {}

  run(params: SqlParams, callback?: RunCallback): RunResult {
    const result: RunResult = {};

    this.pool.query(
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
    if (!this.pool) {
      throw new Error('Database not initialized. Call initDb() first.');
    }
    return new PostgresConnection(this.pool);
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
