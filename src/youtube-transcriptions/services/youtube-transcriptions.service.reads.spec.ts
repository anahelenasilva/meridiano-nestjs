import { DatabaseService } from '@libs/database';
import { mock } from 'jest-mock-extended';
import { AudioFilesCleanupService } from '../../audio-files/audio-files-cleanup.service';
import { NotesCleanupService } from '../../notes/notes-cleanup.service';
import { YoutubeTranscriptionsService } from './youtube-transcriptions.service';

type Callback = (err: Error | null, result?: unknown) => void;

// Answers every all/get call with the same error or result, and records the
// SQL and params the service sent.
function fakeDb(err: Error | null, result?: unknown) {
  const answer = jest.fn((_sql: string, _params: unknown[], cb: Callback) =>
    cb(err, result),
  );
  return { all: answer, get: answer };
}

function setup(db: ReturnType<typeof fakeDb>) {
  const databaseService = mock<DatabaseService>();
  databaseService.getDbConnection.mockReturnValue(db as never);
  return new YoutubeTranscriptionsService(
    databaseService,
    mock<NotesCleanupService>(),
    mock<AudioFilesCleanupService>(),
  );
}

const sqlOf = (db: ReturnType<typeof fakeDb>) =>
  db.all.mock.calls[0][0].replace(/\s+/g, ' ');

const row = {
  id: 't-1',
  videoTitle: 'Video',
  postedAt: '2026-08-01T10:00:00.000Z',
  processedAt: '2026-08-02T11:00:00.000Z',
};

describe('YoutubeTranscriptionsService reads', () => {
  describe('getAllTranscriptions', () => {
    it('selects every row with has_audio, newest processed first, and parses its dates', async () => {
      const db = fakeDb(null, [{ ...row, has_audio: true }]);

      const [result] = await setup(db).getAllTranscriptions();

      expect(sqlOf(db)).toContain('AS has_audio');
      expect(sqlOf(db)).toContain('ORDER BY yt.processed_at DESC');
      expect(db.all.mock.calls[0][1]).toEqual([]);
      expect(result).toEqual(
        expect.objectContaining({
          id: 't-1',
          has_audio: true,
          postedAt: new Date(row.postedAt),
          processedAt: new Date(row.processedAt),
        }),
      );
    });

    it('leaves postedAt undefined when YouTube gave no publish date', async () => {
      const db = fakeDb(null, [{ ...row, postedAt: null, has_audio: false }]);

      const [result] = await setup(db).getAllTranscriptions();

      expect(result.postedAt).toBeUndefined();
      expect(result.has_audio).toBe(false);
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('all failed'));

      await expect(setup(db).getAllTranscriptions()).rejects.toThrow(
        'all failed',
      );
    });
  });

  describe('getTranscriptionById', () => {
    it('looks the row up by id and parses its dates', async () => {
      const db = fakeDb(null, row);

      const result = await setup(db).getTranscriptionById('t-1');

      expect(sqlOf(db)).toContain('WHERE yt.id = ?');
      expect(sqlOf(db)).toContain('JOIN youtube_channels c');
      expect(db.get.mock.calls[0][1]).toEqual(['t-1']);
      expect(result).toEqual(
        expect.objectContaining({
          id: 't-1',
          postedAt: new Date(row.postedAt),
          processedAt: new Date(row.processedAt),
        }),
      );
    });

    it('leaves postedAt undefined when the row has none', async () => {
      const db = fakeDb(null, { ...row, postedAt: null });

      const result = await setup(db).getTranscriptionById('t-1');

      expect(result?.postedAt).toBeUndefined();
    });

    it('resolves null when no row matches', async () => {
      const db = fakeDb(null, undefined);

      await expect(setup(db).getTranscriptionById('t-1')).resolves.toBeNull();
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('get failed'));

      await expect(setup(db).getTranscriptionById('t-1')).rejects.toThrow(
        'get failed',
      );
    });
  });

  describe('getTranscriptionByVideoUrl', () => {
    const url = 'https://www.youtube.com/watch?v=abc123';

    it('looks the row up by video url and returns it as stored', async () => {
      const db = fakeDb(null, row);

      const result = await setup(db).getTranscriptionByVideoUrl(url);

      expect(sqlOf(db)).toContain('WHERE yt.video_url = ?');
      expect(db.get.mock.calls[0][1]).toEqual([url]);
      expect(result).toBe(row);
    });

    it('resolves null when no row matches', async () => {
      const db = fakeDb(null, undefined);

      await expect(
        setup(db).getTranscriptionByVideoUrl(url),
      ).resolves.toBeNull();
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('get failed'));

      await expect(setup(db).getTranscriptionByVideoUrl(url)).rejects.toThrow(
        'get failed',
      );
    });
  });

  describe('getDistinctChannels', () => {
    it('maps each distinct channel row to an id and name, ordered by name', async () => {
      const db = fakeDb(null, [
        { channel_id: 'c-1', channel_name: 'Alpha' },
        { channel_id: 'c-2', channel_name: 'Beta' },
      ]);

      const result = await setup(db).getDistinctChannels();

      expect(sqlOf(db)).toContain(
        'SELECT DISTINCT yt.channel_id, c.name AS channel_name',
      );
      expect(sqlOf(db)).toContain('ORDER BY c.name');
      expect(db.all.mock.calls[0][1]).toEqual([]);
      expect(result).toEqual([
        { id: 'c-1', name: 'Alpha' },
        { id: 'c-2', name: 'Beta' },
      ]);
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('all failed'));

      await expect(setup(db).getDistinctChannels()).rejects.toThrow(
        'all failed',
      );
    });
  });
});
