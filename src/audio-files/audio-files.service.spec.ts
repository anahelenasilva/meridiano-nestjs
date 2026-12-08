import { DatabaseService, PG_UNIQUE_VIOLATION } from '@libs/database';
import { mock } from 'jest-mock-extended';
import { AudioFilesService } from './audio-files.service';

describe('AudioFilesService', () => {
  const mockDatabaseService = mock<DatabaseService>();
  const mockDb = {
    run: jest.fn(),
    get: jest.fn(),
    all: jest.fn(),
  };

  let service: AudioFilesService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
    service = new AudioFilesService(mockDatabaseService);
  });

  describe('saveAudioFile', () => {
    const sourceId = '11111111-1111-1111-1111-111111111111';
    const duplicateError = (message: string, code?: string) =>
      Object.assign(new Error(message), { code });

    it('inserts the row and resolves the id it returns', async () => {
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(null, { id: 'audio-1' });
      });

      const id = await service.saveAudioFile(
        'article',
        sourceId,
        'bucket',
        'key.mp3',
        2048,
        61,
      );

      expect(id).toBe('audio-1');
      const [query, params] = mockDb.get.mock.calls[0];
      expect(query).toContain('INSERT INTO audio_files');
      expect(query).toContain('RETURNING id');
      expect(params).toEqual([
        'article',
        sourceId,
        'bucket',
        'key.mp3',
        2048,
        61,
      ]);
    });

    it('binds a missing duration as null', async () => {
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(null, { id: 'audio-1' });
      });

      await service.saveAudioFile('article', sourceId, 'bucket', 'key', 1);

      expect(mockDb.get.mock.calls[0][1][5]).toBeNull();
    });

    it('resolves null when the insert returns no row', async () => {
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(null, undefined);
      });

      await expect(
        service.saveAudioFile('article', sourceId, 'bucket', 'key', 1),
      ).resolves.toBeNull();
    });

    it('rejects on a duplicate key message without the unique violation code', async () => {
      const error = duplicateError(
        'duplicate key value violates unique constraint',
      );
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(error);
      });

      await expect(
        service.saveAudioFile('article', sourceId, 'bucket', 'key', 1),
      ).rejects.toBe(error);
    });

    it('resolves null on the Postgres unique violation code', async () => {
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(duplicateError('conflict', PG_UNIQUE_VIOLATION));
      });

      await expect(
        service.saveAudioFile('article', sourceId, 'bucket', 'key', 1),
      ).resolves.toBeNull();
    });

    it('rejects with any other database error', async () => {
      const error = duplicateError('db down', '08006');
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(error);
      });

      await expect(
        service.saveAudioFile('article', sourceId, 'bucket', 'key', 1),
      ).rejects.toBe(error);
    });
  });

  describe('getAudioFileBySource', () => {
    const sourceId = '11111111-1111-1111-1111-111111111111';

    it('reads the row for the source and parses its dates', async () => {
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(null, {
          id: 'audio-1',
          source_type: 'article',
          source_id: sourceId,
          s3_bucket: 'bucket',
          s3_key: 'key',
          file_size_bytes: 10,
          duration_seconds: null,
          created_at: '2026-05-17T12:00:00.000Z',
        });
      });

      const audioFile = await service.getAudioFileBySource('article', sourceId);

      expect(mockDb.get.mock.calls[0][1]).toEqual(['article', sourceId]);
      expect(audioFile).toStrictEqual({
        id: 'audio-1',
        source_type: 'article',
        source_id: sourceId,
        s3_bucket: 'bucket',
        s3_key: 'key',
        file_size_bytes: 10,
        duration_seconds: undefined,
        created_at: new Date('2026-05-17T12:00:00.000Z'),
      });
    });

    it('resolves null when the source has no audio', async () => {
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(null, undefined);
      });

      await expect(
        service.getAudioFileBySource('article', sourceId),
      ).resolves.toBeNull();
    });
  });

  describe('listAudioLibrary', () => {
    it('binds limit and offset and parses each row', async () => {
      mockDb.all.mockImplementation((query, params, callback) => {
        callback(null, [
          {
            audio_id: 'audio-1',
            duration_seconds: 12,
            created_at: '2026-05-17T12:00:00.000Z',
          },
        ]);
      });

      const entries = await service.listAudioLibrary(20, 40);

      const [query, params] = mockDb.all.mock.calls[0];
      expect(query).toContain('LIMIT ? OFFSET ?');
      expect(params).toEqual([20, 40]);
      expect(entries).toEqual([
        expect.objectContaining({
          audio_id: 'audio-1',
          duration_seconds: 12,
          created_at: new Date('2026-05-17T12:00:00.000Z'),
        }),
      ]);
    });
  });

  describe('countAudioLibrary', () => {
    it('counts library rows and converts the bigint string', async () => {
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(null, { total: '7' });
      });

      await expect(service.countAudioLibrary()).resolves.toBe(7);
      expect(mockDb.get.mock.calls[0][0]).toContain('SELECT COUNT(*) AS total');
    });

    it('resolves 0 when the count returns no row', async () => {
      mockDb.get.mockImplementation((query, params, callback) => {
        callback(null, undefined);
      });

      await expect(service.countAudioLibrary()).resolves.toBe(0);
    });
  });

  describe('deleteAudioFileBySource', () => {
    const sourceId = '11111111-1111-1111-1111-111111111111';

    it('deletes only the row matching the source type and id', async () => {
      mockDb.run.mockImplementation(function (query, params, callback) {
        callback.call({ changes: 1 }, null);
      });

      const removed = await service.deleteAudioFileBySource(
        'article',
        sourceId,
      );

      expect(removed).toBe(1);
      const [query, params] = mockDb.run.mock.calls[0];
      expect(query).toContain('DELETE FROM audio_files');
      expect(query).toContain('source_type = ? AND source_id = ?');
      expect(params).toEqual(['article', sourceId]);
    });

    it('returns 0 when the source has no audio row', async () => {
      mockDb.run.mockImplementation(function (query, params, callback) {
        callback.call({ changes: 0 }, null);
      });

      const removed = await service.deleteAudioFileBySource(
        'transcription',
        sourceId,
      );

      expect(removed).toBe(0);
    });

    it('rejects when the delete fails', async () => {
      mockDb.run.mockImplementation(function (query, params, callback) {
        callback.call({}, new Error('db down'));
      });

      await expect(
        service.deleteAudioFileBySource('article', sourceId),
      ).rejects.toThrow('db down');
    });
  });
});
