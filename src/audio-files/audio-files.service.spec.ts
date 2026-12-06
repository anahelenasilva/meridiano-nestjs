import { DatabaseService, PG_UNIQUE_VIOLATION } from '@libs/database';
import { mock } from 'jest-mock-extended';
import { AudioFilesService } from './audio-files.service';

describe('AudioFilesService', () => {
  const mockDatabaseService = mock<DatabaseService>();
  const mockStmt = {
    run: jest.fn(),
    finalize: jest.fn(),
  };
  const mockDb = {
    run: jest.fn(),
    prepare: jest.fn(() => mockStmt),
  };

  let service: AudioFilesService;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
    service = new AudioFilesService(mockDatabaseService);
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

  describe('saveAudioFile', () => {
    const save = () =>
      service.saveAudioFile(
        'article',
        '11111111-1111-1111-1111-111111111111',
        'bucket',
        'audio/key.mp3',
        1024,
      );

    function insertCalls(
      err: Error | null,
      context: { lastID?: string } = {},
    ): void {
      mockStmt.run.mockImplementationOnce(function (params, callback) {
        callback.call(context, err);
      });
    }

    it('resolves the new id', async () => {
      insertCalls(null, { lastID: 'audio-1' });

      await expect(save()).resolves.toBe('audio-1');
      expect(mockStmt.finalize).toHaveBeenCalledTimes(1);
    });

    it('resolves null when the audio file already exists', async () => {
      insertCalls(
        Object.assign(new Error('conflict'), { code: PG_UNIQUE_VIOLATION }),
      );

      await expect(save()).resolves.toBeNull();
    });

    it('rejects with an insert error that is not a unique violation', async () => {
      const insertError = new Error(
        'duplicate key value violates unique constraint',
      );
      insertCalls(insertError);

      await expect(save()).rejects.toBe(insertError);
    });
  });
});
