// Jest loads globalSetup with Node's require, so moduleNameMapper does not
// resolve @libs/* here (@jest/core@30.0.0 build/index.js:3148).
import 'tsconfig-paths/register';
import { loadEnv } from '@libs/env/load-env';
import { randomBytes } from 'crypto';
import { Client } from 'pg';
import { DataSource } from 'typeorm';

const DISPOSABLE_DATABASE_URL = 'E2E_DISPOSABLE_DATABASE_URL';
const ADMIN_DATABASE_URL = 'E2E_ADMIN_DATABASE_URL';

function configuredDatabaseUrl(): string {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }
  const user = encodeURIComponent(process.env.DATABASE_USER || 'postgres');
  const password = encodeURIComponent(
    process.env.DATABASE_PASSWORD || 'postgres',
  );
  const host = process.env.DATABASE_HOST || 'localhost';
  const port = process.env.DATABASE_PORT || '5432';
  const name = process.env.DATABASE_NAME || 'meridian';
  return `postgresql://${user}:${password}@${host}:${port}/${name}`;
}

function withDatabase(databaseUrl: string, name: string): string {
  const url = new URL(databaseUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

function ssl() {
  return process.env.DATABASE_SSL === 'true'
    ? { rejectUnauthorized: false }
    : false;
}

async function runOnAdmin(adminUrl: string, sql: string): Promise<void> {
  const client = new Client({ connectionString: adminUrl, ssl: ssl() });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

async function migrate(url: string): Promise<void> {
  const dataSource = new DataSource({
    type: 'postgres',
    url,
    ssl: ssl(),
    migrations: [`${__dirname}/../src/database/migrations/*.ts`],
    migrationsTableName: 'typeorm_migrations',
  });
  await dataSource.initialize();
  try {
    await dataSource.runMigrations({ transaction: 'all' });
  } finally {
    await dataSource.destroy();
  }
}

export async function createDisposableDatabase(): Promise<void> {
  loadEnv();
  const configuredUrl = configuredDatabaseUrl();
  const name = `meridian_e2e_${randomBytes(6).toString('hex')}`;
  const adminUrl = withDatabase(configuredUrl, 'postgres');
  const url = withDatabase(configuredUrl, name);

  await runOnAdmin(adminUrl, `CREATE DATABASE "${name}"`);
  process.env[ADMIN_DATABASE_URL] = adminUrl;
  process.env[DISPOSABLE_DATABASE_URL] = url;

  try {
    await migrate(url);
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
  await runOnAdmin(adminUrl, `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
}
