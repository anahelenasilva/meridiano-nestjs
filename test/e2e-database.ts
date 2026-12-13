// Jest loads globalSetup with Node's require, so moduleNameMapper does not
// resolve @libs/* here (@jest/core@30.0.0 build/index.js:3148).
import 'tsconfig-paths/register';
import { typeormConfig } from '@libs/database/typeorm.config';
import { randomBytes } from 'crypto';
import { DataSource } from 'typeorm';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';

const DISPOSABLE_DATABASE_URL = 'E2E_DISPOSABLE_DATABASE_URL';
const ADMIN_DATABASE_URL = 'E2E_ADMIN_DATABASE_URL';

function postgresConfig(): PostgresConnectionOptions & { url: string } {
  if (typeormConfig.type !== 'postgres' || !typeormConfig.url) {
    throw new Error('typeormConfig has no Postgres url to derive from');
  }
  return { ...typeormConfig, url: typeormConfig.url };
}

function withDatabase(databaseUrl: string, name: string): string {
  const url = new URL(databaseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

async function withDataSource(
  url: string,
  run: (dataSource: DataSource) => Promise<unknown>,
): Promise<void> {
  const dataSource = new DataSource({
    ...postgresConfig(),
    url,
    migrations: [`${__dirname}/../src/database/migrations/*.ts`],
  });
  await dataSource.initialize();
  try {
    await run(dataSource);
  } finally {
    await dataSource.destroy();
  }
}

export async function createDisposableDatabase(): Promise<void> {
  const configuredUrl = postgresConfig().url;
  const name = `meridian_e2e_${randomBytes(6).toString('hex')}`;
  const adminUrl = withDatabase(configuredUrl, 'postgres');
  const url = withDatabase(configuredUrl, name);

  await withDataSource(adminUrl, (admin) =>
    admin.query(`CREATE DATABASE "${name}"`),
  );
  process.env[ADMIN_DATABASE_URL] = adminUrl;
  process.env[DISPOSABLE_DATABASE_URL] = url;

  try {
    await withDataSource(url, (disposable) =>
      disposable.runMigrations({ transaction: 'all' }),
    );
  } catch (error) {
    await dropDisposableDatabase();
    throw error;
  }

  process.env.DATABASE_URL = url;
}

export async function dropDisposableDatabase(): Promise<void> {
  const adminUrl = process.env[ADMIN_DATABASE_URL];
  const disposableUrl = process.env[DISPOSABLE_DATABASE_URL];
  if (!adminUrl || !disposableUrl) {
    return;
  }
  const name = new URL(disposableUrl).pathname.slice(1);
  await withDataSource(adminUrl, (admin) =>
    admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
  );
}
