import { Test, TestingModule } from '@nestjs/testing';
import { mock, mockReset } from 'jest-mock-extended';

import { DatabaseService, PG_UNIQUE_VIOLATION } from '@libs/database';
import { QueueService } from '@libs/queue/queue.service';
import { INestApplication } from '@nestjs/common';
import { ChannelConfig } from '../../shared/types/channel';
import { VideoMetadata, VideoWithTranscript } from '../../shared/types/video';
import { YoutubeChannel } from '../../youtube-channels/youtube-channel';
import { YoutubeChannelsService } from '../../youtube-channels/youtube-channels.service';
import { StorageService } from './storage.service';
import { TranscriptFetcherService } from './transcript-fetcher.service';
import { YoutubeTranscriptionsExtractionService } from './youtube-transcriptions-extraction.service';
import { YoutubeTranscriptionsService } from './youtube-transcriptions.service';
import { YouTubeService } from './youtube.service';

describe('YoutubeTranscriptionsExtractionService', () => {
  let service: YoutubeTranscriptionsExtractionService;
  let app: INestApplication;

  // Mock implementations
  const mockYouTubeService = mock<YouTubeService>();
  const mockTranscriptFetcher = mock<TranscriptFetcherService>();
  const mockStorageService = mock<StorageService>();
  const mockDatabaseService = mock<DatabaseService>();
  const mockQueueService = mock<QueueService>();
  const mockYoutubeChannelsService = mock<YoutubeChannelsService>();
  const mockYoutubeTranscriptionsService = mock<YoutubeTranscriptionsService>();

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        YoutubeTranscriptionsExtractionService,
        {
          provide: YouTubeService,
          useValue: mockYouTubeService,
        },
        {
          provide: TranscriptFetcherService,
          useValue: mockTranscriptFetcher,
        },
        {
          provide: StorageService,
          useValue: mockStorageService,
        },
        {
          provide: DatabaseService,
          useValue: mockDatabaseService,
        },
        {
          provide: QueueService,
          useValue: mockQueueService,
        },
        {
          provide: YoutubeChannelsService,
          useValue: mockYoutubeChannelsService,
        },
        {
          provide: YoutubeTranscriptionsService,
          useValue: mockYoutubeTranscriptionsService,
        },
      ],
    }).compile();

    app = module.createNestApplication();
    await app.init();

    service = module.get<YoutubeTranscriptionsExtractionService>(
      YoutubeTranscriptionsExtractionService,
    );
  });

  beforeEach(() => {
    mockReset(mockYouTubeService);
    mockReset(mockTranscriptFetcher);
    mockReset(mockStorageService);
    mockReset(mockDatabaseService);
    mockReset(mockQueueService);
    mockReset(mockYoutubeChannelsService);
    mockReset(mockYoutubeTranscriptionsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('extractChannelTranscripts', () => {
    it('should extract transcripts from a channel successfully', async () => {
      // Arrange
      const mockChannel: YoutubeChannel = {
        id: '123',
        channelId: 'UC123',
        name: 'Test Channel',
        description: 'Test Description',
        maxVideos: 2,
        enabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        url: 'https://youtube.com/channel/UC123',
      };

      const mockChannelConfig: ChannelConfig = {
        channelId: 'UC123',
        channelName: 'Test Channel',
        channelDescription: 'Test Description',
        maxVideos: 2,
        databaseId: '123',
      };

      const mockVideos: VideoMetadata[] = [
        {
          channel: {
            id: 'UC123',
            databaseId: '123',
            name: 'Test Channel',
            description: 'Test Description',
          },
          videoId: 'video1',
          title: 'Video 1',
          url: 'https://youtube.com/watch?v=video1',
          publishedAt: '2025-01-01',
        },
        {
          channel: {
            id: 'UC123',
            databaseId: '123',
            name: 'Test Channel',
            description: 'Test Description',
          },
          videoId: 'video2',
          title: 'Video 2',
          url: 'https://youtube.com/watch?v=video2',
          publishedAt: '2025-01-02',
        },
      ];

      const mockTranscript = [
        { text: 'Hello', duration: 1000, offset: 0 },
        { text: 'World', duration: 1000, offset: 1000 },
      ];

      mockYouTubeService.getChannelVideos.mockResolvedValue(mockVideos);
      mockTranscriptFetcher.fetch.mockResolvedValue({
        method: 'alternative',
        transcript: mockTranscript,
        transcriptText: 'Hello World',
      });
      mockStorageService.saveTranscript.mockResolvedValue(undefined);
      mockYoutubeChannelsService.getChannelById.mockResolvedValue(mockChannel);

      // Act
      await service.extractChannelTranscripts(mockChannelConfig);

      // Assert
      expect(mockYouTubeService.getChannelVideos).toHaveBeenNthCalledWith(
        1,
        mockChannelConfig,
      );
      expect(mockTranscriptFetcher.fetch).toHaveBeenCalledTimes(2);
      expect(mockStorageService.saveTranscript).toHaveBeenCalledTimes(2);
    });

    it('should throw error when no transcripts are successfully extracted', async () => {
      // Arrange
      const mockChannelConfig: ChannelConfig = {
        channelId: 'UC123',
        databaseId: '123',
        channelName: 'Test Channel',
        channelDescription: 'Test Description',
        maxVideos: 2,
      };

      const mockVideos: VideoMetadata[] = [
        {
          channel: {
            id: 'UC123',
            databaseId: '123',
            name: 'Test Channel',
            description: 'Test Description',
          },
          videoId: 'video1',
          title: 'Video 1',
          url: 'https://youtube.com/watch?v=video1',
          publishedAt: '2025-01-01',
        },
      ];

      mockYouTubeService.getChannelVideos.mockResolvedValue(mockVideos);
      mockTranscriptFetcher.fetch.mockRejectedValue(
        new Error('Transcript not available'),
      );

      // Act & Assert
      await expect(
        service.extractChannelTranscripts(mockChannelConfig),
      ).rejects.toThrow(
        new Error(
          'Failed to extract any transcripts from channel Test Channel (1 video(s) failed)',
        ),
      );
    });

    it('should continue processing when some videos fail', async () => {
      // Arrange
      const mockChannelConfig: ChannelConfig = {
        channelId: 'UC123',
        channelName: 'Test Channel',
        channelDescription: 'Test Description',
        maxVideos: 2,
        databaseId: '123',
      };

      const mockVideos: VideoMetadata[] = [
        {
          channel: {
            id: 'UC123',
            databaseId: '123',
            name: 'Test Channel',
            description: 'Test Description',
          },
          videoId: 'video1',
          title: 'Video 1',
          url: 'https://youtube.com/watch?v=video1',
          publishedAt: '2025-01-01',
        },
        {
          channel: {
            id: 'UC123',
            databaseId: '123',
            name: 'Test Channel',
            description: 'Test Description',
          },
          videoId: 'video`2',
          title: 'Video 2',
          url: 'https://youtube.com/watch?v=video2',
          publishedAt: '2025-01-02',
        },
      ];

      const mockTranscript = [{ text: 'Hello', duration: 1000, offset: 0 }];

      mockYouTubeService.getChannelVideos.mockResolvedValue(mockVideos);
      mockTranscriptFetcher.fetch
        .mockRejectedValueOnce(new Error('Transcript not available'))
        .mockResolvedValueOnce({
          method: 'alternative',
          transcript: mockTranscript,
          transcriptText: 'Hello',
        });
      mockStorageService.saveTranscript.mockResolvedValue(undefined);

      // Act
      await service.extractChannelTranscripts(mockChannelConfig);

      // Assert
      expect(mockTranscriptFetcher.fetch).toHaveBeenCalledTimes(2);
      expect(mockStorageService.saveTranscript).toHaveBeenCalledTimes(1);
    });
  });

  describe('extractAll', () => {
    it('should extract transcripts from all channels', async () => {
      // Arrange
      const mockChannels = [
        {
          channelId: 'UC123',
          databaseId: '123',
          channelName: 'Channel 1',
          channelDescription: 'Test Description',
          maxVideos: 1,
        },
        {
          channelId: 'UC456',
          databaseId: '456',
          channelName: 'Channel 2',
          channelDescription: 'Test Description',
          maxVideos: 1,
        },
      ];

      const mockVideos: VideoMetadata[] = [
        {
          channel: {
            id: 'UC123',
            databaseId: '123',
            name: 'Test Channel',
            description: 'Test Description',
          },
          videoId: 'video1',
          title: 'Video 1',
          url: 'https://youtube.com/watch?v=video1',
          publishedAt: '2025-01-01',
        },
      ];

      const mockTranscript = [{ text: 'Hello', duration: 1000, offset: 0 }];

      mockYouTubeService.getChannelVideos.mockResolvedValue(mockVideos);
      mockTranscriptFetcher.fetch.mockResolvedValue({
        method: 'alternative',
        transcript: mockTranscript,
        transcriptText: 'Hello',
      });
      mockStorageService.saveTranscript.mockResolvedValue(undefined);

      // Act
      const result = await service.extractAll(mockChannels);

      // Assert
      expect(result).toEqual({ succeeded: 2, failed: 0 });
      expect(mockYouTubeService.getChannelVideos).toHaveBeenCalledTimes(2);
    });

    it('should continue when some channels fail', async () => {
      // Arrange
      const mockChannels: ChannelConfig[] = [
        {
          channelId: 'UC123',
          databaseId: '123',
          channelName: 'Channel 1',
          channelDescription: 'Test Description',
          maxVideos: 1,
        },
        {
          channelId: 'UC456',
          databaseId: '456',
          channelName: 'Channel 2',
          channelDescription: 'Test Description',
          maxVideos: 1,
        },
      ];

      mockYouTubeService.getChannelVideos
        .mockRejectedValueOnce(new Error('Channel not found'))
        .mockResolvedValueOnce([
          {
            channel: {
              id: 'UC123',
              databaseId: '123',
              name: 'Test Channel',
              description: 'Test Description',
            },
            videoId: 'video1',
            title: 'Video 1',
            url: 'https://youtube.com/watch?v=video1',
            publishedAt: '2025-01-01',
          },
        ]);

      mockTranscriptFetcher.fetch.mockResolvedValue({
        method: 'alternative',
        transcript: [{ text: 'Hello', duration: 1000, offset: 0 }],
        transcriptText: 'Hello',
      });
      mockStorageService.saveTranscript.mockResolvedValue(undefined);

      // Act
      const result = await service.extractAll(mockChannels);

      // Assert
      expect(result).toEqual({ succeeded: 1, failed: 1 });
      expect(mockYouTubeService.getChannelVideos).toHaveBeenCalledTimes(2);
      expect(mockStorageService.saveTranscript).toHaveBeenCalledTimes(1);
    });
  });

  describe('processSingleVideoUrl', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('resolves the channel by its database uuid, not the youtube channelId', async () => {
      const channelDbId = 'c23fe6f0-ae5c-409d-910a-2581c7232359';
      mockYoutubeChannelsService.getChannelById.mockResolvedValue(null);

      await expect(
        service.processSingleVideoUrl('https://youtu.be/abc', channelDbId),
      ).rejects.toThrow(
        new Error(
          'Channel c23fe6f0-ae5c-409d-910a-2581c7232359 not found in configuration',
        ),
      );

      expect(mockYoutubeChannelsService.getChannelById).toHaveBeenCalledWith(
        channelDbId,
      );
    });

    it('fetches the transcript through the proxy and enqueues its summary', async () => {
      const channelDbId = 'c23fe6f0-ae5c-409d-910a-2581c7232359';
      mockYoutubeChannelsService.getChannelById.mockResolvedValue({
        id: channelDbId,
        channelId: 'UC123',
        name: 'Test Channel',
        description: 'Test Description',
        maxVideos: 1,
        enabled: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        url: 'https://youtube.com/channel/UC123',
      });
      mockYouTubeService.getVideoMetadata.mockResolvedValue({
        channel: {
          id: 'UC123',
          databaseId: channelDbId,
          name: 'Test Channel',
          description: 'Test Description',
        },
        videoId: 'dQw4w9WgXcQ',
        title: 'Video 1',
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        publishedAt: '2025-01-01',
      });
      mockTranscriptFetcher.fetch.mockResolvedValue({
        method: 'innertube',
        transcript: [{ text: 'Hello', duration: 1000, offset: 0 }],
        transcriptText: 'Hello',
      });
      jest.spyOn(service, 'addTranscription').mockResolvedValue('t-1');

      const id = await service.processSingleVideoUrl(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        channelDbId,
        'http://proxy:8080',
      );

      expect(id).toBe('t-1');
      expect(mockTranscriptFetcher.fetch).toHaveBeenCalledWith('dQw4w9WgXcQ', {
        proxyUrl: 'http://proxy:8080',
      });
      expect(mockQueueService.addTranscriptionSummaryJob).toHaveBeenCalledWith(
        't-1',
        'Hello',
        'Video 1',
        undefined,
        channelDbId,
      );
    });
  });

  describe('addTranscription', () => {
    type RowCallback = (err: Error | null, row?: unknown) => void;

    const video: VideoWithTranscript = {
      channel: {
        id: 'UC123',
        databaseId: 'ch-db-1',
        name: 'Channel',
        description: '',
      },
      videoId: 'vid-1',
      title: 'A video',
      url: 'https://www.youtube.com/watch?v=vid-1',
      publishedAt: '2025-01-01',
      thumbnailUrl: 'https://img/vid-1.jpg',
      transcript: [],
      transcriptText: 'Hello',
    };

    const insertAnswers = (err: Error | null, row?: unknown) => {
      const db = {
        get: jest.fn((_sql: string, _params: unknown[], cb: RowCallback) =>
          cb(err, row),
        ),
      };
      mockDatabaseService.getDbConnection.mockReturnValue(db as never);
      return db;
    };

    const uniqueError = (message: string, code?: string) =>
      Object.assign(new Error(message), { code });

    beforeEach(() => {
      // processSingleVideoUrl's tests stub addTranscription on the shared
      // service instance.
      jest.restoreAllMocks();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('inserts the row and resolves the id it returns', async () => {
      jest.useFakeTimers({ now: new Date('2026-12-06T10:00:00.000Z') });
      const db = insertAnswers(null, { id: 't-1' });

      await expect(
        service.addTranscription(video, 'A summary', 'Be brief'),
      ).resolves.toBe('t-1');

      const [sql, params] = db.get.mock.calls[0];
      expect(sql).toContain('INSERT INTO youtube_transcriptions');
      expect(sql).toContain('RETURNING id');
      expect(params).toEqual([
        'ch-db-1',
        'A video',
        '2025-01-01',
        'https://www.youtube.com/watch?v=vid-1',
        '2026-12-06T10:00:00.000Z',
        'Hello',
        'A summary',
        'https://img/vid-1.jpg',
        'Be brief',
      ]);
    });

    it('binds an unknown publish date and missing optionals as null', async () => {
      const db = insertAnswers(null, { id: 't-1' });

      await service.addTranscription({
        ...video,
        publishedAt: 'Unknown',
        thumbnailUrl: undefined,
      });

      const params = db.get.mock.calls[0][1];
      expect(params[2]).toBeNull();
      expect(params[6]).toBeNull();
      expect(params[7]).toBeNull();
      expect(params[8]).toBeNull();
    });

    it('resolves null when the insert returns no row', async () => {
      insertAnswers(null, undefined);

      await expect(service.addTranscription(video)).resolves.toBeNull();
    });

    it('resolves null and logs on the Postgres unique violation code', async () => {
      insertAnswers(uniqueError('conflict', PG_UNIQUE_VIOLATION));
      const logSpy = jest
        .spyOn(service['logger'], 'log')
        .mockImplementation(() => undefined);

      await expect(service.addTranscription(video)).resolves.toBeNull();
      expect(logSpy).toHaveBeenCalledWith(
        'Transcription already exists for video: A video [videoId=vid-1, channelId=UC123]',
      );
      logSpy.mockRestore();
    });

    it.each([
      ['a duplicate key message', uniqueError('duplicate key value violates')],
      ['a UNIQUE constraint message', uniqueError('UNIQUE constraint failed')],
      ['any other database error', uniqueError('connection lost', '08006')],
    ])('rejects with %s', async (_label, error) => {
      insertAnswers(error);

      await expect(service.addTranscription(video)).rejects.toBe(error);
    });
  });
});
