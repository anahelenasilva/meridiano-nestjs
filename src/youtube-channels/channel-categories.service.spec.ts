import { DatabaseService, RunCallback } from '@libs/database';
import { InternalServerErrorException } from '@nestjs/common';
import { mock } from 'jest-mock-extended';
import { ChannelCategoriesService } from './channel-categories.service';

const CATEGORY_ROW = {
  id: 'cat-1',
  name: 'tech',
  color: '#3b82f6',
  created_at: '2026-09-01T12:00:00.000Z',
  updated_at: '2026-09-02T12:00:00.000Z',
};

const CATEGORY = {
  id: 'cat-1',
  name: 'tech',
  color: '#3b82f6',
  createdAt: new Date('2026-09-01T12:00:00.000Z'),
  updatedAt: new Date('2026-09-02T12:00:00.000Z'),
};

type RowsCallback = (err: Error | null, rows?: unknown[]) => void;

describe('ChannelCategoriesService', () => {
  const mockDatabaseService = mock<DatabaseService>();
  const mockDb = {
    all: jest.fn(),
    run: jest.fn(),
  };
  let service: ChannelCategoriesService;

  const allReturns = (rows: unknown[]) =>
    mockDb.all.mockImplementationOnce(
      (_sql: string, _params: unknown[], callback: RowsCallback) => {
        callback(null, rows);
      },
    );

  const allFails = () =>
    mockDb.all.mockImplementationOnce(
      (_sql: string, _params: unknown[], callback: RowsCallback) => {
        callback(new Error('connection lost'));
      },
    );

  const runSucceeds = () =>
    mockDb.run.mockImplementation(
      (_sql: string, _params: unknown[], callback: RunCallback) => {
        callback.call({ changes: 1 }, null);
      },
    );

  const runFails = () =>
    mockDb.run.mockImplementation(
      (_sql: string, _params: unknown[], callback: RunCallback) => {
        callback.call({}, new Error('connection lost'));
      },
    );

  const silenceConsoleError = () =>
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

  let transactionOutcome: Promise<unknown> | undefined;

  beforeEach(() => {
    transactionOutcome = undefined;
    mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
    mockDatabaseService.transaction.mockImplementation((work) => {
      transactionOutcome = work(mockDb as never);
      return transactionOutcome as never;
    });
    service = new ChannelCategoriesService(mockDatabaseService);
  });

  describe('getCategoriesForChannel', () => {
    it('maps the categories assigned to the channel', async () => {
      allReturns([CATEGORY_ROW]);

      await expect(service.getCategoriesForChannel('ch-1')).resolves.toEqual([
        CATEGORY,
      ]);
      const [sql, params] = mockDb.all.mock.calls[0];
      expect(sql).toContain('WHERE cc.channel_id = ?');
      expect(params).toEqual(['ch-1']);
    });

    it('logs and rejects a read failure with an InternalServerErrorException', async () => {
      allFails();
      const consoleError = silenceConsoleError();

      await expect(service.getCategoriesForChannel('ch-1')).rejects.toEqual(
        new InternalServerErrorException('Failed to load channel categories'),
      );
      expect(consoleError).toHaveBeenCalledWith(
        'Error loading categories of channel ch-1:',
        new Error('connection lost'),
      );
    });
  });

  describe('getCategoriesForChannels', () => {
    it('resolves an empty map without querying when given no ids', async () => {
      const result = await service.getCategoriesForChannels([]);

      expect(result).toEqual(new Map());
      expect(mockDb.all).not.toHaveBeenCalled();
    });

    it('groups the categories by channel in one query', async () => {
      allReturns([
        { ...CATEGORY_ROW, channel_id: 'ch-1' },
        { ...CATEGORY_ROW, id: 'cat-2', name: 'news', channel_id: 'ch-1' },
        { ...CATEGORY_ROW, channel_id: 'ch-2' },
      ]);

      const result = await service.getCategoriesForChannels(['ch-1', 'ch-2']);

      expect(result).toEqual(
        new Map([
          ['ch-1', [CATEGORY, { ...CATEGORY, id: 'cat-2', name: 'news' }]],
          ['ch-2', [CATEGORY]],
        ]),
      );
      const [sql, params] = mockDb.all.mock.calls[0];
      expect(sql).toContain('WHERE cc.channel_id = ANY(?)');
      expect(params).toEqual([['ch-1', 'ch-2']]);
    });

    it('logs and rejects a read failure with an InternalServerErrorException', async () => {
      allFails();
      const consoleError = silenceConsoleError();

      await expect(
        service.getCategoriesForChannels(['ch-1', 'ch-2']),
      ).rejects.toEqual(
        new InternalServerErrorException('Failed to load channel categories'),
      );
      expect(consoleError).toHaveBeenCalledWith(
        'Error loading categories of 2 channels:',
        new Error('connection lost'),
      );
    });
  });

  describe('replaceChannelCategories', () => {
    it('removes dropped ids and adds new ones, leaving kept ids alone', async () => {
      allReturns([{ category_id: 'keep' }, { category_id: 'drop' }]);
      runSucceeds();

      await service.replaceChannelCategories('ch-1', ['keep', 'add']);

      const [readSql, readParams] = mockDb.all.mock.calls[0];
      expect(readSql).toBe(
        'SELECT category_id FROM channel_categories WHERE channel_id = ?',
      );
      expect(readParams).toEqual(['ch-1']);

      expect(mockDb.run).toHaveBeenCalledTimes(2);
      const [deleteSql, deleteParams] = mockDb.run.mock.calls[0];
      expect(deleteSql).toBe(
        'DELETE FROM channel_categories WHERE channel_id = ? AND category_id = ANY(?)',
      );
      expect(deleteParams).toEqual(['ch-1', ['drop']]);

      const [insertSql, insertParams] = mockDb.run.mock.calls[1];
      expect(insertSql).toContain('VALUES (?, ?)');
      expect(insertSql).toContain('ON CONFLICT DO NOTHING');
      expect(insertSql).toContain('RETURNING channel_id');
      expect(insertParams).toEqual(['ch-1', 'add']);
    });

    it('binds one placeholder pair per added id', async () => {
      allReturns([]);
      runSucceeds();

      await service.replaceChannelCategories('ch-1', ['a', 'b']);

      expect(mockDb.run).toHaveBeenCalledTimes(1);
      const [insertSql, insertParams] = mockDb.run.mock.calls[0];
      expect(insertSql).toContain('VALUES (?, ?), (?, ?)');
      expect(insertParams).toEqual(['ch-1', 'a', 'ch-1', 'b']);
    });

    it('writes nothing when the submitted set matches the current one', async () => {
      allReturns([{ category_id: 'keep' }]);

      await service.replaceChannelCategories('ch-1', ['keep']);

      expect(mockDb.run).not.toHaveBeenCalled();
    });

    it('logs and rejects a failed read of the current set with an InternalServerErrorException', async () => {
      allFails();
      const consoleError = silenceConsoleError();

      await expect(
        service.replaceChannelCategories('ch-1', ['add']),
      ).rejects.toEqual(
        new InternalServerErrorException('Failed to load channel categories'),
      );
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        'Error loading categories of channel ch-1:',
        new Error('connection lost'),
      );
    });

    it('logs and rejects a failed removal with an InternalServerErrorException', async () => {
      allReturns([{ category_id: 'drop' }]);
      runFails();
      const consoleError = silenceConsoleError();

      await expect(
        service.replaceChannelCategories('ch-1', []),
      ).rejects.toEqual(
        new InternalServerErrorException('Failed to update channel categories'),
      );
      expect(consoleError).toHaveBeenCalledTimes(1);
      expect(consoleError).toHaveBeenCalledWith(
        'Error writing categories of channel ch-1:',
        new Error('connection lost'),
      );
    });

    it('rejects a failed insert with an InternalServerErrorException', async () => {
      allReturns([]);
      runFails();
      silenceConsoleError();

      await expect(
        service.replaceChannelCategories('ch-1', ['add']),
      ).rejects.toEqual(
        new InternalServerErrorException('Failed to update channel categories'),
      );
    });

    it('runs the read, the delete and the insert in one transaction', async () => {
      allReturns([{ category_id: 'drop' }]);
      runSucceeds();

      await service.replaceChannelCategories('ch-1', ['add']);

      expect(mockDatabaseService.transaction).toHaveBeenCalledTimes(1);
      expect(mockDatabaseService.getDbConnection).not.toHaveBeenCalled();
      expect(mockDb.all).toHaveBeenCalledTimes(1);
      expect(mockDb.run).toHaveBeenCalledTimes(2);
    });

    it('rejects the transaction when the insert fails after the delete', async () => {
      allReturns([{ category_id: 'old' }]);
      silenceConsoleError();
      mockDb.run
        .mockImplementationOnce(
          (_sql: string, _params: unknown[], callback: RunCallback) => {
            callback.call({ changes: 1 }, null);
          },
        )
        .mockImplementationOnce(
          (_sql: string, _params: unknown[], callback: RunCallback) => {
            callback.call({}, new Error('insert failed'));
          },
        );

      await expect(
        service.replaceChannelCategories('ch-1', ['new']),
      ).rejects.toEqual(
        new InternalServerErrorException('Failed to update channel categories'),
      );

      const [, deleteParams] = mockDb.run.mock.calls[0];
      expect(deleteParams).toEqual(['ch-1', ['old']]);
      const [, insertParams] = mockDb.run.mock.calls[1];
      expect(insertParams).toEqual(['ch-1', 'new']);
      await expect(transactionOutcome).rejects.toEqual(
        new InternalServerErrorException('Failed to update channel categories'),
      );
    });

    it('logs and rejects with an InternalServerErrorException when the transaction itself fails', async () => {
      const failure = new Error('commit failed');
      mockDatabaseService.transaction.mockRejectedValue(failure);
      const consoleError = silenceConsoleError();

      await expect(
        service.replaceChannelCategories('ch-1', ['add']),
      ).rejects.toEqual(
        new InternalServerErrorException('Failed to update channel categories'),
      );
      expect(consoleError).toHaveBeenCalledWith(
        'Error replacing categories of channel ch-1:',
        failure,
      );
    });
  });
});
