import { DatabaseService } from '@libs/database';
import { mock } from 'jest-mock-extended';
import { AudioFilesCleanupService } from '../../audio-files/audio-files-cleanup.service';
import { NotesCleanupService } from '../../notes/notes-cleanup.service';
import { YoutubeTranscriptionsService } from './youtube-transcriptions.service';

type Callback = (err: Error | null, result?: unknown) => void;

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
const paramsOf = (db: ReturnType<typeof fakeDb>) => db.all.mock.calls[0][1];

const allFilters = {
  channel_id: 'c-1',
  channel_name: 'Alpha',
  search: 'nest',
  start_date: '2026-08-01',
  end_date: '2026-08-31',
};
const allFiltersWhere =
  'WHERE 1=1 AND yt.channel_id = ? AND c.name = ?' +
  ' AND (yt.video_title LIKE ? OR yt.transcription_text LIKE ? OR yt.transcription_summary LIKE ?)' +
  ' AND DATE(yt.posted_at) >= ? AND DATE(yt.posted_at) <= ?';
const allFiltersParams = [
  'c-1',
  'Alpha',
  '%nest%',
  '%nest%',
  '%nest%',
  '2026-08-01',
  '2026-08-31',
];

describe('YoutubeTranscriptionsService paginated reads', () => {
  describe('getTranscriptionsPaginated', () => {
    it('defaults to page 1 of 20, newest posted first, with no filter', async () => {
      const db = fakeDb(null, []);

      await setup(db).getTranscriptionsPaginated({});

      expect(sqlOf(db)).toMatch(
        /WHERE 1=1 ORDER BY yt\.posted_at DESC LIMIT \? OFFSET \?$/,
      );
      expect(sqlOf(db)).toContain('JOIN youtube_channels c');
      expect(paramsOf(db)).toEqual([20, 0]);
    });

    it('adds a clause and its params for every filter, in order', async () => {
      const db = fakeDb(null, []);

      await setup(db).getTranscriptionsPaginated({
        ...allFilters,
        page: 3,
        perPage: 10,
      });

      expect(sqlOf(db)).toContain(`${allFiltersWhere} ORDER BY`);
      expect(paramsOf(db)).toEqual([...allFiltersParams, 10, 20]);
    });

    it.each([
      ['video_title', 'asc', 'yt.video_title ASC'],
      ['processed_at', 'desc', 'yt.processed_at DESC'],
      ['channel_name', 'asc', 'c.name ASC'],
      ['posted_at', 'asc', 'yt.posted_at ASC'],
      ['unknown', 'sideways', 'yt.posted_at DESC'],
    ])('sorts by %s %s as ORDER BY %s', async (sort_by, direction, orderBy) => {
      const db = fakeDb(null, []);

      await setup(db).getTranscriptionsPaginated({
        sort_by,
        direction,
      } as never);

      expect(sqlOf(db)).toContain(`ORDER BY ${orderBy} LIMIT`);
    });

    it('parses the dates of each row', async () => {
      const db = fakeDb(null, [
        {
          id: 't-1',
          postedAt: '2026-08-01T10:00:00.000Z',
          processedAt: '2026-08-02T11:00:00.000Z',
        },
        { id: 't-2', postedAt: null, processedAt: '2026-08-03T11:00:00.000Z' },
      ]);

      const result = await setup(db).getTranscriptionsPaginated({});

      expect(result).toEqual([
        expect.objectContaining({
          id: 't-1',
          postedAt: new Date('2026-08-01T10:00:00.000Z'),
          processedAt: new Date('2026-08-02T11:00:00.000Z'),
        }),
        expect.objectContaining({
          id: 't-2',
          postedAt: undefined,
          processedAt: new Date('2026-08-03T11:00:00.000Z'),
        }),
      ]);
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('all failed'));

      await expect(setup(db).getTranscriptionsPaginated({})).rejects.toThrow(
        'all failed',
      );
    });
  });

  describe('countTotalTranscriptions', () => {
    it('counts every row when no filter is given', async () => {
      const db = fakeDb(null, { count: 7 });

      const total = await setup(db).countTotalTranscriptions({});

      expect(total).toBe(7);
      expect(sqlOf(db)).toMatch(
        /^ SELECT COUNT\(\*\) as count FROM youtube_transcriptions yt JOIN youtube_channels c ON c\.id = yt\.channel_id WHERE 1=1$/,
      );
      expect(paramsOf(db)).toEqual([]);
    });

    it('adds a clause and its params for every filter, in order', async () => {
      const db = fakeDb(null, { count: 2 });

      await setup(db).countTotalTranscriptions(allFilters);

      expect(sqlOf(db)).toMatch(
        new RegExp(`${escapeRegExp(allFiltersWhere)}$`),
      );
      expect(paramsOf(db)).toEqual(allFiltersParams);
    });

    it('resolves 0 when the query returns no row', async () => {
      const db = fakeDb(null, undefined);

      await expect(setup(db).countTotalTranscriptions({})).resolves.toBe(0);
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('get failed'));

      await expect(setup(db).countTotalTranscriptions({})).rejects.toThrow(
        'get failed',
      );
    });
  });
});

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
