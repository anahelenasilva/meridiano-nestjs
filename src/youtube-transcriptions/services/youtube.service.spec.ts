import { Innertube, YTNodes } from 'youtubei.js/web';
import { ChannelConfig } from '../../shared/types/channel';
import { YouTubeService } from './youtube.service';

const NOW = new Date(2024, 4, 31, 22, 30);
const ONE_HOUR_AGO = new Date(2024, 4, 31, 21, 30).toISOString();

const channelConfig: ChannelConfig = {
  databaseId: 'db-1',
  channelId: 'UC123',
  channelName: 'Channel',
  channelDescription: 'About the channel',
  maxVideos: 10,
};

const channel = {
  id: 'UC123',
  databaseId: 'db-1',
  name: 'Channel',
  description: 'About the channel',
};

const video = (videoId: string, overrides: object = {}) =>
  Object.assign(new YTNodes.Video({}), {
    video_id: videoId,
    title: { text: `Title ${videoId}` },
    published: { text: '1 hour ago' },
    description: `About ${videoId}`,
    thumbnails: [{ url: `https://img/${videoId}.jpg` }],
    ...overrides,
  });

describe('YouTubeService', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('getChannelVideos', () => {
    const channelReturns = (videos: unknown[]) =>
      jest.spyOn(Innertube, 'create').mockResolvedValue({
        getChannel: jest.fn().mockResolvedValue({
          getVideos: jest.fn().mockResolvedValue({ videos }),
        }),
      } as never);

    it('builds VideoMetadata for each Video node', async () => {
      channelReturns([video('abc')]);

      await expect(
        new YouTubeService().getChannelVideos(channelConfig),
      ).resolves.toEqual([
        {
          channel,
          videoId: 'abc',
          title: 'Title abc',
          url: 'https://www.youtube.com/watch?v=abc',
          publishedAt: ONE_HOUR_AGO,
          description: 'About abc',
          thumbnailUrl: 'https://img/abc.jpg',
        },
      ]);
    });

    it('skips non-Video nodes without counting them toward maxVideos', async () => {
      channelReturns([
        new YTNodes.ReelItem({}),
        video('abc'),
        new YTNodes.ShortsLockupView({}),
        video('def'),
      ]);

      const videos = await new YouTubeService().getChannelVideos({
        ...channelConfig,
        maxVideos: 2,
      });

      expect(videos.map((v) => v.videoId)).toEqual(['abc', 'def']);
    });

    it('returns an empty list when the channel has only non-Video nodes', async () => {
      channelReturns([
        new YTNodes.ReelItem({}),
        new YTNodes.ShortsLockupView({}),
      ]);

      await expect(
        new YouTubeService().getChannelVideos(channelConfig),
      ).resolves.toEqual([]);
    });

    it('asks Innertube for English results from the US', async () => {
      const create = channelReturns([]);

      await new YouTubeService().getChannelVideos(channelConfig);

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ lang: 'en', location: 'US' }),
      );
    });

    it('stops at maxVideos', async () => {
      channelReturns([video('abc'), video('def'), video('ghi')]);

      const videos = await new YouTubeService().getChannelVideos({
        ...channelConfig,
        maxVideos: 2,
      });

      expect(videos.map((v) => v.videoId)).toEqual(['abc', 'def']);
    });

    it("falls back to 'No title' for a video with no title text", async () => {
      channelReturns([video('abc', { title: {} })]);

      const [first] = await new YouTubeService().getChannelVideos(
        channelConfig,
      );

      expect(first.title).toBe('No title');
    });

    it("gives an undated video publishedAt 'Unknown' and keeps going", async () => {
      channelReturns([video('abc', { published: undefined }), video('def')]);

      const videos = await new YouTubeService().getChannelVideos(channelConfig);

      expect(videos.map((v) => [v.videoId, v.publishedAt])).toEqual([
        ['abc', 'Unknown'],
        ['def', ONE_HOUR_AGO],
      ]);
    });

    it('leaves thumbnailUrl undefined for a video with no thumbnails', async () => {
      channelReturns([video('abc', { thumbnails: [] })]);

      const [first] = await new YouTubeService().getChannelVideos(
        channelConfig,
      );

      expect(first).toStrictEqual(
        expect.objectContaining({ thumbnailUrl: undefined }),
      );
    });

    it('throws when Innertube.create resolves no client', async () => {
      jest.spyOn(Innertube, 'create').mockResolvedValue(null as never);

      await expect(
        new YouTubeService().getChannelVideos(channelConfig),
      ).rejects.toThrow(new Error('Failed to initialize YouTube client'));
    });

    it('rethrows when the channel fetch fails', async () => {
      const failure = new Error('Channel not found');
      jest.spyOn(Innertube, 'create').mockResolvedValue({
        getChannel: jest.fn().mockRejectedValue(failure),
      } as never);

      await expect(
        new YouTubeService().getChannelVideos(channelConfig),
      ).rejects.toBe(failure);
      expect(console.error).toHaveBeenCalledWith(
        'Error fetching videos from channel Channel (UC123):',
        failure,
      );
    });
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

  describe('Innertube client', () => {
    it('creates one client with a local session and no player script, and reuses it', async () => {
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
          retrieve_player: false,
        }),
      );
      expect(getInfo).toHaveBeenNthCalledWith(1, 'abc');
      expect(getInfo).toHaveBeenNthCalledWith(2, 'def');
    });
  });
});
