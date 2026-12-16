import { Test, TestingModule } from '@nestjs/testing';
import { mock, mockReset } from 'jest-mock-extended';

import { DatabaseService } from '@libs/database';
import { INestApplication, NotFoundException } from '@nestjs/common';
import { AudioFilesCleanupService } from '../../audio-files/audio-files-cleanup.service';
import { NotesCleanupService } from '../../notes/notes-cleanup.service';
import { answerWith, collapseSql, runReporting } from './test-helpers';
import { YoutubeTranscriptionsService } from './youtube-transcriptions.service';

describe('YoutubeTranscriptionsService', () => {
  let service: YoutubeTranscriptionsService;
  let app: INestApplication;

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

  afterAll(async () => {
    await app.close();
  });

  describe('delete', () => {
    const transcriptionId = '33333333-3333-3333-3333-333333333333';

    const deleteReports = (changes: number, err: Error | null = null) => {
      const mockDb = { run: runReporting(changes, err) };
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
        new Error('delete failed'),
      );
      expect(
        mockNotesCleanupService.purgeNotesForSource,
      ).not.toHaveBeenCalled();
      expect(
        mockAudioFilesCleanupService.purgeAudioForSource,
      ).not.toHaveBeenCalled();
    });
  });

  describe('updateChannel', () => {
    const transcriptionId = '33333333-3333-3333-3333-333333333333';
    const channelId = '44444444-4444-4444-4444-444444444444';

    const updateReports = (changes: number, err: Error | null = null) => {
      const mockDb = { run: runReporting(changes, err) };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
      return mockDb;
    };

    it('sets only the channel foreign key of the row', async () => {
      const mockDb = updateReports(1);

      await expect(
        service.updateChannel(transcriptionId, channelId),
      ).resolves.toBeUndefined();

      expect(mockDb.run).toHaveBeenCalledWith(
        'UPDATE youtube_transcriptions SET channel_id = ? WHERE id = ?',
        [channelId, transcriptionId],
        expect.any(Function),
      );
    });

    it('throws NotFoundException when no row matches', async () => {
      updateReports(0);

      await expect(
        service.updateChannel(transcriptionId, channelId),
      ).rejects.toThrow(
        new NotFoundException('YouTube transcription not found'),
      );
    });

    it('rejects with the database error', async () => {
      updateReports(0, new Error('update failed'));

      await expect(
        service.updateChannel(transcriptionId, channelId),
      ).rejects.toThrow(new Error('update failed'));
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
      const mockDb = { all: answerWith(null) };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);

      const found = await service.findExistingVideoUrls(['u1']);

      expect(found.size).toBe(0);
    });

    it('rejects with the database error', async () => {
      const mockDb = { all: answerWith(new Error('all failed')) };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);

      await expect(service.findExistingVideoUrls(['u1'])).rejects.toThrow(
        new Error('all failed'),
      );
    });
  });

  describe('updateTranscriptionSummary', () => {
    const runReports = (err: Error | null) => {
      const mockDb = { run: runReporting(err ? undefined : 1, err) };
      mockDatabaseService.getDbConnection.mockReturnValue(mockDb as never);
      return mockDb;
    };

    it('writes the summary to the row', async () => {
      const mockDb = runReports(null);

      await expect(
        service.updateTranscriptionSummary('t-1', 'A summary'),
      ).resolves.toBeUndefined();

      const sql = collapseSql(mockDb.run.mock.calls[0][0]);
      expect(sql).toContain('UPDATE youtube_transcriptions');
      expect(sql).toContain('SET transcription_summary = ?');
      expect(sql).toContain('WHERE id = ?');
      expect(mockDb.run).toHaveBeenCalledWith(
        expect.any(String),
        ['A summary', 't-1'],
        expect.any(Function),
      );
    });

    it('rejects with the database error', async () => {
      const error = new Error('update failed');
      runReports(error);

      await expect(
        service.updateTranscriptionSummary('t-1', 'A summary'),
      ).rejects.toBe(error);
    });
  });
});
