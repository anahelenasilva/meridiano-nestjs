import { Test, TestingModule } from '@nestjs/testing';
import { mock } from 'jest-mock-extended';
import { DataSource } from 'typeorm';
import { DatabaseModule } from './database.module';
import { DatabaseService } from './database.service';

jest.mock('typeorm', () => {
  const mockDataSourceInstance = {
    runMigrations: jest.fn().mockResolvedValue([]),
    destroy: jest.fn().mockResolvedValue(undefined),
  };
  return {
    DataSource: jest.fn().mockImplementation(() => mockDataSourceInstance),
  };
});

jest.mock('@nestjs/typeorm', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DataSource } = require('typeorm');
  const MockTypeOrmModule = class {} as any;
  MockTypeOrmModule.forRoot = jest.fn(() => ({
    module: MockTypeOrmModule,
    providers: [
      {
        provide: DataSource,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-return
        useFactory: () => new DataSource({} as any),
      },
    ],
    exports: [MockTypeOrmModule, DataSource],
    imports: [],
    controllers: [],
    global: true,
  }));
  return {
    TypeOrmModule: MockTypeOrmModule,
  };
});

describe('DatabaseModule', () => {
  let module: TestingModule;
  let closedByTest: boolean;
  const mockDatabaseService = mock<DatabaseService>();
  const mockDataSource = mock<DataSource>();

  beforeEach(async () => {
    closedByTest = false;

    mockDatabaseService.initDb.mockResolvedValue(undefined);
    mockDatabaseService.closeDb.mockResolvedValue(undefined);
    mockDatabaseService.onModuleDestroy.mockResolvedValue(undefined);
    mockDataSource.runMigrations.mockResolvedValue([]);
    mockDataSource.destroy.mockResolvedValue(undefined);

    module = await Test.createTestingModule({
      imports: [DatabaseModule],
    })
      .overrideProvider(DatabaseService)
      .useValue(mockDatabaseService)
      .overrideProvider(DataSource)
      .useValue(mockDataSource)
      .compile();
  });

  afterEach(async () => {
    if (!closedByTest) {
      await module.close();
    }
  });

  it('should compile successfully', () => {
    expect(module).toBeDefined();
  });

  it('should provide DatabaseService', () => {
    const service = module.get<DatabaseService>(DatabaseService);
    expect(service).toBeDefined();
  });

  it('should export DatabaseService', () => {
    const service = module.get<DatabaseService>(DatabaseService);
    expect(service).toBeDefined();
  });

  it('should run migrations before initializing the injected DatabaseService', async () => {
    const calls: string[] = [];
    mockDataSource.runMigrations.mockImplementationOnce(() => {
      calls.push('runMigrations');
      return Promise.resolve([]);
    });
    mockDatabaseService.initDb.mockImplementationOnce(() => {
      calls.push('initDb');
      return Promise.resolve();
    });

    await module.init();

    expect(calls).toEqual(['runMigrations', 'initDb']);
  });

  it('should run all pending migrations in one transaction', async () => {
    const consoleLog = jest
      .spyOn(console, 'log')
      .mockImplementation(() => undefined);

    await module.init();

    expect(mockDataSource.runMigrations).toHaveBeenCalledWith({
      transaction: 'all',
    });
    expect(consoleLog.mock.calls).toEqual([
      ['Running pending migrations...'],
      ['Migrations completed successfully'],
    ]);
    consoleLog.mockRestore();
  });

  it('should reject onModuleInit and skip initDb when migrations fail', async () => {
    const consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    const migrationError = new Error('migration failed');
    mockDataSource.runMigrations.mockRejectedValueOnce(migrationError);

    await expect(module.get(DatabaseModule).onModuleInit()).rejects.toBe(
      migrationError,
    );

    expect(consoleError).toHaveBeenCalledWith(
      'Error running migrations:',
      migrationError,
    );
    expect(mockDatabaseService.initDb).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('should close the injected DatabaseService on module destroy', async () => {
    await module.init();
    await module.close();
    closedByTest = true;

    expect(mockDatabaseService.closeDb).toHaveBeenCalledTimes(1);
  });
});
