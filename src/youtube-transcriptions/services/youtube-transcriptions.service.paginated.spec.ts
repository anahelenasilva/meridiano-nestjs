import { PaginatedYoutubeTranscriptionInput } from '../dto/paginated-youtub-transcription-input.dto';
import { fakeDb, makeService, paramsOf, sqlOf } from './test-helpers';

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

      await makeService(db).getTranscriptionsPaginated({});

      expect(sqlOf(db.all)).toMatch(
        /WHERE 1=1 ORDER BY yt\.posted_at DESC LIMIT \? OFFSET \?$/,
      );
      expect(sqlOf(db.all)).toContain('JOIN youtube_channels c');
      expect(paramsOf(db.all)).toEqual([20, 0]);
    });

    it('adds a clause and its params for every filter, in order', async () => {
      const db = fakeDb(null, []);

      await makeService(db).getTranscriptionsPaginated({
        ...allFilters,
        page: 3,
        perPage: 10,
      });

      expect(sqlOf(db.all)).toContain(`${allFiltersWhere} ORDER BY`);
      expect(paramsOf(db.all)).toEqual([...allFiltersParams, 10, 20]);
    });

    it.each([
      ['video_title', 'asc', 'yt.video_title ASC'],
      ['processed_at', 'desc', 'yt.processed_at DESC'],
      ['channel_name', 'asc', 'c.name ASC'],
      ['posted_at', 'asc', 'yt.posted_at ASC'],
      ['unknown', 'sideways', 'yt.posted_at DESC'],
    ])('sorts by %s %s as ORDER BY %s', async (sort_by, direction, orderBy) => {
      const db = fakeDb(null, []);

      // 'sideways' is outside the direction union on purpose: the service
      // falls back to DESC for anything but 'asc'.
      await makeService(db).getTranscriptionsPaginated({
        sort_by,
        direction: direction as PaginatedYoutubeTranscriptionInput['direction'],
      });

      expect(sqlOf(db.all)).toContain(`ORDER BY ${orderBy} LIMIT`);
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

      const result = await makeService(db).getTranscriptionsPaginated({});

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

      await expect(
        makeService(db).getTranscriptionsPaginated({}),
      ).rejects.toThrow(new Error('all failed'));
    });
  });

  describe('countTotalTranscriptions', () => {
    it('counts every row when no filter is given', async () => {
      // pg returns COUNT(*) as a bigint string.
      const db = fakeDb(null, { count: 7 });

      const total = await makeService(db).countTotalTranscriptions({});

      expect(total).toBe(7);
      expect(sqlOf(db.get)).toContain('SELECT COUNT(*) as count');
      expect(sqlOf(db.get)).toMatch(/WHERE 1=1$/);
      expect(paramsOf(db.get)).toEqual([]);
    });

    it('adds a clause and its params for every filter, in order', async () => {
      const db = fakeDb(null, { count: 2 });

      await makeService(db).countTotalTranscriptions(allFilters);

      expect(sqlOf(db.get)).toMatch(
        new RegExp(`${escapeRegExp(allFiltersWhere)}$`),
      );
      expect(paramsOf(db.get)).toEqual(allFiltersParams);
    });

    it('resolves 0 when the query returns no row', async () => {
      const db = fakeDb(null, undefined);

      await expect(makeService(db).countTotalTranscriptions({})).resolves.toBe(
        0,
      );
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('get failed'));

      await expect(
        makeService(db).countTotalTranscriptions({}),
      ).rejects.toThrow(new Error('get failed'));
    });
  });
});

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
