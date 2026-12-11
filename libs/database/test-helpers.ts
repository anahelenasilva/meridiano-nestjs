import { Test, TestingModule } from '@nestjs/testing';
import { mock } from 'jest-mock-extended';
import { Pool } from 'pg';
import { DatabaseService } from './database.service';

export const mockPoolInstance = mock<Pool>();

const DATABASE_ENV_KEYS = [
  'DATABASE_URL',
  'DATABASE_USER',
  'DATABASE_PASSWORD',
  'DATABASE_HOST',
  'DATABASE_PORT',
  'DATABASE_NAME',
] as const;

export function useDatabaseService(): () => DatabaseService {
  let service: DatabaseService;
  let savedEnv: Record<string, string | undefined>;

  beforeEach(async () => {
    jest.mocked(Pool).mockImplementation(() => mockPoolInstance);

    savedEnv = Object.fromEntries(
      DATABASE_ENV_KEYS.map((key) => [key, process.env[key]]),
    );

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
    for (const key of DATABASE_ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  });

  return () => service;
}
