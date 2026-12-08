import { fakeDb, makeService, paramsOf, sqlOf } from './test-helpers';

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

      const [result] = await makeService(db).getAllTranscriptions();

      expect(sqlOf(db.all)).toContain('AS has_audio');
      expect(sqlOf(db.all)).toContain('ORDER BY yt.processed_at DESC');
      expect(paramsOf(db.all)).toEqual([]);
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

      const [result] = await makeService(db).getAllTranscriptions();

      expect(result.postedAt).toBeUndefined();
      expect(result.has_audio).toBe(false);
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('all failed'));

      await expect(makeService(db).getAllTranscriptions()).rejects.toThrow(
        new Error('all failed'),
      );
    });
  });

  describe('getTranscriptionById', () => {
    it('looks the row up by id and parses its dates', async () => {
      const db = fakeDb(null, row);

      const result = await makeService(db).getTranscriptionById('t-1');

      expect(sqlOf(db.get)).toContain('WHERE yt.id = ?');
      expect(sqlOf(db.get)).toContain('JOIN youtube_channels c');
      expect(paramsOf(db.get)).toEqual(['t-1']);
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

      const result = await makeService(db).getTranscriptionById('t-1');

      expect(result?.postedAt).toBeUndefined();
    });

    it('resolves null when no row matches', async () => {
      const db = fakeDb(null, undefined);

      await expect(
        makeService(db).getTranscriptionById('t-1'),
      ).resolves.toBeNull();
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('get failed'));

      await expect(makeService(db).getTranscriptionById('t-1')).rejects.toThrow(
        new Error('get failed'),
      );
    });
  });

  describe('getTranscriptionByVideoUrl', () => {
    const url = 'https://www.youtube.com/watch?v=abc123';

    it('looks the row up by video url and returns it as stored', async () => {
      const db = fakeDb(null, row);

      const result = await makeService(db).getTranscriptionByVideoUrl(url);

      expect(sqlOf(db.get)).toContain('WHERE yt.video_url = ?');
      expect(paramsOf(db.get)).toEqual([url]);
      expect(result).toBe(row);
    });

    it('resolves null when no row matches', async () => {
      const db = fakeDb(null, undefined);

      await expect(
        makeService(db).getTranscriptionByVideoUrl(url),
      ).resolves.toBeNull();
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('get failed'));

      await expect(
        makeService(db).getTranscriptionByVideoUrl(url),
      ).rejects.toThrow(new Error('get failed'));
    });
  });

  describe('getDistinctChannels', () => {
    it('maps each distinct channel row to an id and name, ordered by name', async () => {
      const db = fakeDb(null, [
        { channel_id: 'c-1', channel_name: 'Alpha' },
        { channel_id: 'c-2', channel_name: 'Beta' },
      ]);

      const result = await makeService(db).getDistinctChannels();

      expect(sqlOf(db.all)).toContain(
        'SELECT DISTINCT yt.channel_id, c.name AS channel_name',
      );
      expect(sqlOf(db.all)).toContain('ORDER BY c.name');
      expect(paramsOf(db.all)).toEqual([]);
      expect(result).toEqual([
        { id: 'c-1', name: 'Alpha' },
        { id: 'c-2', name: 'Beta' },
      ]);
    });

    it('rejects with the database error', async () => {
      const db = fakeDb(new Error('all failed'));

      await expect(makeService(db).getDistinctChannels()).rejects.toThrow(
        new Error('all failed'),
      );
    });
  });
});
