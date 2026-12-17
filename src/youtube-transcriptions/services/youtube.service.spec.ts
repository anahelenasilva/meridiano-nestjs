import { Innertube } from 'youtubei.js/web';
import { YouTubeService } from './youtube.service';

const NOW = new Date(2024, 4, 31, 22, 30);
const channel = {
  id: 'UC123',
  databaseId: 'db-1',
  name: 'Channel',
  description: 'About the channel',
};

describe('YouTubeService', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('getVideoMetadata', () => {
    const basicInfoReturns = (basicInfo: object) =>
      jest.spyOn(Innertube, 'create').mockResolvedValue({
        getInfo: jest.fn().mockResolvedValue({ basic_info: basicInfo }),
      } as never);

    const getVideoMetadata = () =>
      new YouTubeService().getVideoMetadata(
        'abc',
        'UC123',
        'Channel',
        'About the channel',
        'db-1',
      );

    it('builds VideoMetadata from the video basic info', async () => {
      basicInfoReturns({
        title: 'Title abc',
        start_timestamp: new Date(2024, 0, 15, 9, 0),
        short_description: 'About abc',
        thumbnail: [{ url: 'https://img/abc.jpg' }],
      });

      await expect(getVideoMetadata()).resolves.toEqual({
        channel,
        videoId: 'abc',
        title: 'Title abc',
        url: 'https://www.youtube.com/watch?v=abc',
        publishedAt: new Date(2024, 0, 15, 9, 0).toISOString(),
        description: 'About abc',
        thumbnailUrl: 'https://img/abc.jpg',
      });
    });

    it("falls back to 'No title' and now for a video with bare basic info", async () => {
      basicInfoReturns({});

      await expect(getVideoMetadata()).resolves.toMatchObject({
        title: 'No title',
        publishedAt: NOW.toISOString(),
        description: undefined,
        thumbnailUrl: undefined,
      });
    });

    it('leaves thumbnailUrl undefined when the thumbnail list is empty', async () => {
      basicInfoReturns({ thumbnail: [] });

      await expect(getVideoMetadata()).resolves.toStrictEqual(
        expect.objectContaining({ thumbnailUrl: undefined }),
      );
    });

    it('throws when Innertube.create resolves no client', async () => {
      jest.spyOn(Innertube, 'create').mockResolvedValue(null as never);

      await expect(getVideoMetadata()).rejects.toThrow(
        new Error('Failed to initialize YouTube client'),
      );
    });

    it('logs the video id and rethrows when the info fetch fails', async () => {
      const failure = new Error('Video unavailable');
      jest.spyOn(Innertube, 'create').mockResolvedValue({
        getInfo: jest.fn().mockRejectedValue(failure),
      } as never);

      await expect(getVideoMetadata()).rejects.toBe(failure);
      expect(console.error).toHaveBeenCalledWith(
        'Error fetching metadata for video abc:',
        failure,
      );
    });
  });

  describe('getVideoUploader', () => {
    const basicInfoReturns = (basicInfo: object) => {
      const getInfo = jest.fn().mockResolvedValue({ basic_info: basicInfo });
      jest.spyOn(Innertube, 'create').mockResolvedValue({ getInfo } as never);
      return getInfo;
    };

    it("reads the uploader's channel id and name from the video basic info", async () => {
      const getInfo = basicInfoReturns({
        channel_id: 'UCfireship',
        channel: { id: 'UCfireship', name: 'Fireship', url: 'u' },
        author: 'Fireship author',
      });

      await expect(
        new YouTubeService().getVideoUploader('abc'),
      ).resolves.toStrictEqual({ channelId: 'UCfireship', name: 'Fireship' });
      expect(getInfo).toHaveBeenCalledWith('abc');
    });

    it('falls back to the author when the info has no channel', async () => {
      basicInfoReturns({
        channel_id: 'UCfireship',
        channel: null,
        author: 'Jeff',
      });

      await expect(
        new YouTubeService().getVideoUploader('abc'),
      ).resolves.toStrictEqual({ channelId: 'UCfireship', name: 'Jeff' });
    });

    it('reports undefined for a missing or empty channel id and name', async () => {
      basicInfoReturns({ channel_id: '', channel: { name: '' }, author: '' });

      await expect(
        new YouTubeService().getVideoUploader('abc'),
      ).resolves.toStrictEqual({ channelId: undefined, name: undefined });
    });

    it('rethrows when the info fetch fails', async () => {
      const failure = new Error('Video unavailable');
      jest.spyOn(Innertube, 'create').mockResolvedValue({
        getInfo: jest.fn().mockRejectedValue(failure),
      } as never);

      await expect(new YouTubeService().getVideoUploader('abc')).rejects.toBe(
        failure,
      );
    });
  });

  describe('Innertube client', () => {
    it('creates one client with a local session, English US results and no player script, and reuses it', async () => {
      const getInfo = jest.fn().mockResolvedValue({ basic_info: {} });
      const create = jest
        .spyOn(Innertube, 'create')
        .mockResolvedValue({ getInfo } as never);
      const service = new YouTubeService();

      await service.getVideoMetadata('abc', 'UC123', 'Channel', '', 'db-1');
      await service.getVideoMetadata('def', 'UC123', 'Channel', '', 'db-1');

      expect(create).toHaveBeenCalledTimes(1);
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          generate_session_locally: true,
          lang: 'en',
          location: 'US',
          retrieve_player: false,
        }),
      );
      expect(getInfo).toHaveBeenNthCalledWith(1, 'abc');
      expect(getInfo).toHaveBeenNthCalledWith(2, 'def');
    });
  });
});
