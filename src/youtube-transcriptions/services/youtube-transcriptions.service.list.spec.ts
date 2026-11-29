import {
  answerWith,
  FakeDb,
  makeService,
  paramsOf,
  sqlOf,
} from './test-helpers';

// db.all answers the page query, db.get the count query.
function fakeDb(rows: unknown[], countRow: unknown): FakeDb {
  return { all: answerWith(null, rows), get: answerWith(null, countRow) };
}

const TRANSCRIPTION_DATE_SQL =
  'COALESCE(yt.posted_at::timestamp, yt.processed_at)';

describe('YoutubeTranscriptionsService.listTranscriptions', () => {
  it('matches every row with no filter and pages from offset 0', async () => {
    const db = fakeDb([], { count: '0' });

    await makeService(db).listTranscriptions({}, { page: 1, perPage: 10 });

    const pageSql = sqlOf(db.all);
    const countSql = sqlOf(db.get);
    expect(pageSql).toContain('WHERE TRUE ORDER BY');
    expect(pageSql).toContain(
      `ORDER BY ${TRANSCRIPTION_DATE_SQL} DESC, yt.id DESC LIMIT ? OFFSET ?`,
    );
    expect(pageSql).toContain('AS has_audio');
    expect(paramsOf(db.all)).toEqual([10, 0]);
    expect(countSql).toContain('SELECT COUNT(*) AS count');
    expect(countSql).toMatch(/WHERE TRUE\s*$/);
    expect(paramsOf(db.get)).toEqual([]);
  });

  it('joins every filter with AND and passes the channel id for both columns', async () => {
    const db = fakeDb([], { count: '0' });

    await makeService(db).listTranscriptions(
      { channelId: 'UC123', startDate: '2026-08-01', endDate: '2026-08-31' },
      { page: 3, perPage: 25 },
    );

    const where =
      `WHERE (yt.channel_id::text = ? OR c.channel_id = ?)` +
      ` AND DATE(${TRANSCRIPTION_DATE_SQL}) >= ? AND DATE(${TRANSCRIPTION_DATE_SQL}) <= ?`;
    const filterParams = ['UC123', 'UC123', '2026-08-01', '2026-08-31'];
    expect(sqlOf(db.all)).toContain(where);
    expect(paramsOf(db.all)).toEqual([...filterParams, 25, 50]);
    expect(sqlOf(db.get)).toContain(where);
    expect(paramsOf(db.get)).toEqual(filterParams);
  });

  it('adds only the end date clause when that is the only filter', async () => {
    const db = fakeDb([], { count: '0' });

    await makeService(db).listTranscriptions(
      { endDate: '2026-08-31' },
      { page: 1, perPage: 10 },
    );

    expect(sqlOf(db.get)).toMatch(
      new RegExp(`WHERE DATE\\(COALESCE\\(.*\\)\\) <= \\?\\s*$`),
    );
    expect(paramsOf(db.get)).toEqual(['2026-08-31']);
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

    const result = await makeService(db).listTranscriptions(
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

    const result = await makeService(db).listTranscriptions(
      {},
      { page: 1, perPage: 10 },
    );

    expect(result.total).toBe(0);
  });
});
