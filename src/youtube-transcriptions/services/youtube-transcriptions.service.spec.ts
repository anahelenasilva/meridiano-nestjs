import { Test, TestingModule } from '@nestjs/testing';
import { mock, mockReset } from 'jest-mock-extended';

import { DatabaseService } from '@libs/database';
import { INestApplication, NotFoundException } from '@nestjs/common';
import { AudioFilesCleanupService } from '../../audio-files/audio-files-cleanup.service';
import { NotesCleanupService } from '../../notes/notes-cleanup.service';
import { YoutubeTranscriptionsService } from './youtube-transcriptions.service';

describe('YoutubeTranscriptionsService', () => {
  let service: YoutubeTranscriptionsService;
  let app: INestApplication;

  // Mock implementations
  const mockDatabaseService = mock<DatabaseService>();
  const mockNotesCleanupService = mock<NotesCleanupService>();
  const mockAudioFilesCleanupService = mock<AudioFilesCleanupService>();

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        YoutubeTranscriptionsService,
        {
          provide: DatabaseService,
          useValue: mockDatabaseService,
        },
        {
          provide: NotesCleanupService,
          useValue: mockNotesCleanupService,
        },
        {
          provide: AudioFilesCleanupService,
          useValue: mockAudioFilesCleanupService,
        },
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();

    service = module.get<YoutubeTranscriptionsService>(
      YoutubeTranscriptionsService,
    );
  });

  beforeEach(() => {
    mockReset(mockDatabaseService);
    mockReset(mockNotesCleanupService);
    mockNotesCleanupService.purgeNotesForSource.mockResolvedValue(0);
    mockReset(mockAudioFilesCleanupService);
    mockAudioFilesCleanupService.purgeAudioForSource.mockResolvedValue();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('delete', () => {
    const transcriptionId = '33333333-3333-3333-3333-333333333333';
    type RunCallback = (this: { changes?: number }, err: Error | null) => void;

    const deleteReports = (changes: number, err: Error | null = null) => {
      const mockDb = {
        run: jest.fn((_sql: string, _params: unknown[], cb: RunCallback) => {
          cb.call({ changes }, err);
        }),
      };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
      return mockDb;
    };

    it('deletes the row, then purges its notes and audio', async () => {
      const mockDb = deleteReports(1);

      await service.delete(transcriptionId);

      expect(mockDb.run).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM youtube_transcriptions'),
        [transcriptionId],
        expect.any(Function),
      );
      expect(mockNotesCleanupService.purgeNotesForSource).toHaveBeenCalledWith(
        'transcription',
        transcriptionId,
      );
      expect(
        mockAudioFilesCleanupService.purgeAudioForSource,
      ).toHaveBeenCalledWith('transcription', transcriptionId);
    });

    it('throws NotFoundException and purges nothing when no row matches', async () => {
      deleteReports(0);

      await expect(service.delete(transcriptionId)).rejects.toThrow(
        new NotFoundException('YouTube transcription not found'),
      );
      expect(
        mockNotesCleanupService.purgeNotesForSource,
      ).not.toHaveBeenCalled();
      expect(
        mockAudioFilesCleanupService.purgeAudioForSource,
      ).not.toHaveBeenCalled();
    });

    it('does not purge notes or audio when the transcription delete fails', async () => {
      deleteReports(0, new Error('delete failed'));

      await expect(service.delete(transcriptionId)).rejects.toThrow(
        'delete failed',
      );
      expect(
        mockNotesCleanupService.purgeNotesForSource,
      ).not.toHaveBeenCalled();
      expect(
        mockAudioFilesCleanupService.purgeAudioForSource,
      ).not.toHaveBeenCalled();
    });
  });

  describe('findExistingVideoUrls', () => {
    it('returns the subset of urls already stored', async () => {
      const mockDb = {
        all: jest.fn(
          (
            _sql: string,
            _params: string[],
            cb: (e: Error | null, rows: unknown[]) => void,
          ) =>
            cb(null, [{ video_url: 'https://www.youtube.com/watch?v=abc123' }]),
        ),
      };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);

      const found = await service.findExistingVideoUrls([
        'https://www.youtube.com/watch?v=abc123',
        'https://www.youtube.com/watch?v=def456',
      ]);

      expect(found.has('https://www.youtube.com/watch?v=abc123')).toBe(true);
      expect(found.has('https://www.youtube.com/watch?v=def456')).toBe(false);
      expect(mockDb.all).toHaveBeenCalledWith(
        expect.stringContaining('IN (?, ?)'),
        [
          'https://www.youtube.com/watch?v=abc123',
          'https://www.youtube.com/watch?v=def456',
        ],
        expect.any(Function),
      );
    });

    it('skips the query entirely for an empty list', async () => {
      const mockDb = { all: jest.fn() };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);

      const found = await service.findExistingVideoUrls([]);

      expect(found.size).toBe(0);
      expect(mockDb.all).not.toHaveBeenCalled();
    });

    it('resolves an empty set when the driver passes no rows', async () => {
      const mockDb = {
        all: jest.fn(
          (_sql: string, _params: string[], cb: (e: Error | null) => void) =>
            cb(null),
        ),
      };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);

      const found = await service.findExistingVideoUrls(['u1']);

      expect(found.size).toBe(0);
    });

    it('rejects with the database error', async () => {
      const mockDb = {
        all: jest.fn(
          (_sql: string, _params: string[], cb: (e: Error | null) => void) =>
            cb(new Error('all failed')),
        ),
      };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);

      await expect(service.findExistingVideoUrls(['u1'])).rejects.toThrow(
        'all failed',
      );
    });
  });

  describe('updateTranscriptionSummary', () => {
    const preparedStatement = (err: Error | null) => {
      const stmt = {
        run: jest.fn((_params: unknown[], cb: (e: Error | null) => void) =>
          cb(err),
        ),
        finalize: jest.fn(),
      };
      const mockDb = { prepare: jest.fn().mockReturnValue(stmt) };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
      return { mockDb, stmt };
    };

    it('writes the summary to the row and finalizes the statement', async () => {
      const { mockDb, stmt } = preparedStatement(null);

      await service.updateTranscriptionSummary('t-1', 'A summary');

      const sql = (mockDb.prepare.mock.calls[0][0] as string).replace(
        /\s+/g,
        ' ',
      );
      expect(sql.trim()).toBe(
        'UPDATE youtube_transcriptions SET transcription_summary = ? WHERE id = ?',
      );
      expect(stmt.run).toHaveBeenCalledWith(
        ['A summary', 't-1'],
        expect.any(Function),
      );
      expect(stmt.finalize).toHaveBeenCalledTimes(1);
    });

    it('rejects with the database error and still finalizes the statement', async () => {
      const { stmt } = preparedStatement(new Error('update failed'));

      await expect(
        service.updateTranscriptionSummary('t-1', 'A summary'),
      ).rejects.toThrow('update failed');
      expect(stmt.finalize).toHaveBeenCalledTimes(1);
    });
  });
});
