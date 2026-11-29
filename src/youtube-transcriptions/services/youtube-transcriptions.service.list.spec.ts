import { DatabaseService } from '@libs/database';
import { mock } from 'jest-mock-extended';
import { AudioFilesCleanupService } from '../../audio-files/audio-files-cleanup.service';
import { NotesCleanupService } from '../../notes/notes-cleanup.service';
import { YoutubeTranscriptionsService } from './youtube-transcriptions.service';

type Callback = (err: Error | null, result?: unknown) => void;

// db.all answers the page query, db.get the count query.
function fakeDb(rows: unknown[], countRow: unknown) {
  return {
    all: jest.fn((_sql: string, _params: unknown[], cb: Callback) =>
      cb(null, rows),
    ),
    get: jest.fn((_sql: string, _params: unknown[], cb: Callback) =>
      cb(null, countRow),
    ),
  };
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

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');
const DATE = 'COALESCE(yt.posted_at::timestamp, yt.processed_at)';

describe('YoutubeTranscriptionsService.listTranscriptions', () => {
  it('matches every row with no filter and pages from offset 0', async () => {
    const db = fakeDb([], { count: '0' });

    await setup(db).listTranscriptions({}, { page: 1, perPage: 10 });

    const [pageSql, pageParams] = db.all.mock.calls[0];
    const [countSql, countParams] = db.get.mock.calls[0];
    expect(collapse(pageSql)).toContain('WHERE TRUE ORDER BY');
    expect(collapse(pageSql)).toContain(
      `ORDER BY ${DATE} DESC, yt.id DESC LIMIT ? OFFSET ?`,
    );
    expect(collapse(pageSql)).toContain('AS has_audio');
    expect(pageParams).toEqual([10, 0]);
    expect(collapse(countSql)).toContain('SELECT COUNT(*) AS count');
    expect(collapse(countSql)).toMatch(/WHERE TRUE\s*$/);
    expect(countParams).toEqual([]);
  });

  it('joins every filter with AND and passes the channel id for both columns', async () => {
    const db = fakeDb([], { count: '0' });

    await setup(db).listTranscriptions(
      { channelId: 'UC123', startDate: '2026-08-01', endDate: '2026-08-31' },
      { page: 3, perPage: 25 },
    );

    const where =
      `WHERE (yt.channel_id::text = ? OR c.channel_id = ?)` +
      ` AND DATE(${DATE}) >= ? AND DATE(${DATE}) <= ?`;
    const filterParams = ['UC123', 'UC123', '2026-08-01', '2026-08-31'];
    expect(collapse(db.all.mock.calls[0][0])).toContain(where);
    expect(db.all.mock.calls[0][1]).toEqual([...filterParams, 25, 50]);
    expect(collapse(db.get.mock.calls[0][0])).toContain(where);
    expect(db.get.mock.calls[0][1]).toEqual(filterParams);
  });

  it('adds only the end date clause when that is the only filter', async () => {
    const db = fakeDb([], { count: '0' });

    await setup(db).listTranscriptions(
      { endDate: '2026-08-31' },
      { page: 1, perPage: 10 },
    );

    expect(collapse(db.get.mock.calls[0][0])).toMatch(
      new RegExp(`WHERE DATE\\(COALESCE\\(.*\\)\\) <= \\?\\s*$`),
    );
    expect(db.get.mock.calls[0][1]).toEqual(['2026-08-31']);
  });

  it('returns the page with parsed dates and the total as a number', async () => {
    const db = fakeDb(
      [
        {
          id: 't-1',
          postedAt: '2026-08-01T10:00:00.000Z',
          processedAt: '2026-08-02T11:00:00.000Z',
        },
        { id: 't-2', postedAt: null, processedAt: '2026-08-03T11:00:00.000Z' },
      ],
      { count: '42' },
    );

    const result = await setup(db).listTranscriptions(
      {},
      { page: 1, perPage: 10 },
    );

    expect(result.total).toBe(42);
    expect(result.transcriptions).toEqual([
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

  it('reports a total of 0 when the count query returns no row', async () => {
    const db = fakeDb([], undefined);

    const result = await setup(db).listTranscriptions(
      {},
      { page: 1, perPage: 10 },
    );

    expect(result.total).toBe(0);
  });
});
